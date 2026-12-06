package com.peder.iptv;

import android.graphics.Color;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.extractor.DefaultExtractorsFactory;
import androidx.media3.extractor.ts.DefaultTsPayloadReaderFactory;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.CaptionStyleCompat;
import androidx.media3.ui.PlayerView;
import androidx.media3.ui.SubtitleView;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;

/**
 * Plays video with ExoPlayer in a PlayerView placed underneath the (see-through) WebView.
 * The web side (android/web/android.js) wraps this in a stand-in for <video>.
 * Every report to the web side is a "video" event: { type: "state" | "tracks" | "error", s: session, ... }.
 */
@OptIn(markerClass = UnstableApi.class)
@CapacitorPlugin(name = "PederNative")
public class PederNativePlugin extends Plugin {

    private static final int TICK_MS = 250;

    private final Handler main = new Handler(Looper.getMainLooper());
    private ExoPlayer player;
    private PlayerView view;
    private int session = 0;
    private boolean ticking = false;

    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            if (player == null || session == 0) { ticking = false; return; }
            if (player.isPlaying()) sendState();
            main.postDelayed(this, TICK_MS);
        }
    };

    /* ---------------- player ---------------- */

    private void ensurePlayer() {
        if (player != null) return;
        String ua = getBridge().getWebView().getSettings().getUserAgentString();
        DefaultHttpDataSource.Factory http = new DefaultHttpDataSource.Factory()
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(20000)
            .setReadTimeoutMs(30000)
            .setUserAgent(ua);
        DefaultExtractorsFactory extractors = new DefaultExtractorsFactory()
            .setConstantBitrateSeekingEnabled(true)
            .setTsExtractorFlags(DefaultTsPayloadReaderFactory.FLAG_ALLOW_NON_IDR_KEYFRAMES);
        DefaultMediaSourceFactory sources = new DefaultMediaSourceFactory(new DefaultDataSource.Factory(getContext(), http), extractors);
        // start as soon as a little has arrived (the web side shows "Loading the video…" meanwhile)
        DefaultLoadControl load = new DefaultLoadControl.Builder().setBufferDurationsMs(15000, 50000, 1000, 2500).build();
        DefaultRenderersFactory renderers = new DefaultRenderersFactory(getContext()).setEnableDecoderFallback(true);

        player = new ExoPlayer.Builder(getContext(), renderers)
            .setMediaSourceFactory(sources)
            .setLoadControl(load)
            .build();
        player.addListener(listener);

        view = new PlayerView(getActivity());
        view.setUseController(false);
        view.setShutterBackgroundColor(Color.BLACK);
        view.setBackgroundColor(Color.BLACK);
        view.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        view.setKeepContentOnPlayerReset(false);
        view.setFocusable(false);
        view.setPlayer(player);
        if (view.getSubtitleView() != null) {
            // large, easy-to-read subtitles on a dark box
            view.getSubtitleView().setApplyEmbeddedStyles(false);
            view.getSubtitleView().setFractionalTextSize(0.06f);
            view.getSubtitleView().setStyle(new CaptionStyleCompat(
                Color.WHITE, 0xC8000000, Color.TRANSPARENT, CaptionStyleCompat.EDGE_TYPE_NONE, Color.BLACK, null));
        }
        WebView web = getBridge().getWebView();
        ViewGroup parent = (ViewGroup) web.getParent();
        parent.addView(view, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        view.setVisibility(View.GONE);
    }

    private final Player.Listener listener = new Player.Listener() {
        @Override
        public void onEvents(@NonNull Player p, @NonNull Player.Events events) {
            if (events.containsAny(Player.EVENT_PLAYBACK_STATE_CHANGED, Player.EVENT_PLAY_WHEN_READY_CHANGED,
                Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_TIMELINE_CHANGED, Player.EVENT_POSITION_DISCONTINUITY)) {
                sendState();
            }
        }

        @Override
        public void onTracksChanged(@NonNull Tracks tracks) {
            sendTracks();
        }

        @Override
        public void onPlayerError(@NonNull PlaybackException error) {
            if (player == null) return;
            if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                // a live stream fell behind: jump to the live edge again
                player.seekToDefaultPosition();
                player.prepare();
                return;
            }
            JSObject d = base("error");
            boolean net = error.errorCode >= 2000 && error.errorCode < 3000;
            d.put("code", net ? 2 : 4); // like MediaError: 2 = network, 4 = not supported
            d.put("msg", error.getErrorCodeName() + ": " + error.getMessage());
            emit(d);
        }
    };

    private JSObject base(String type) {
        JSObject d = new JSObject();
        d.put("type", type);
        d.put("s", session);
        return d;
    }

    private void emit(JSObject d) {
        notifyListeners("video", d);
    }

    private void sendState() {
        if (player == null || session == 0) return;
        JSObject d = base("state");
        int state = player.getPlaybackState();
        d.put("st", state);
        d.put("pwr", player.getPlayWhenReady());
        d.put("playing", player.isPlaying());
        d.put("pos", Math.max(0, player.getCurrentPosition()) / 1000.0);
        long dur = player.getDuration();
        double durSec;
        if (player.isCurrentMediaItemLive()) durSec = -2;                          // live: Infinity
        else if (dur != C.TIME_UNSET && dur > 0) durSec = dur / 1000.0;
        else if (state == Player.STATE_READY || state == Player.STATE_ENDED) durSec = -2; // endless stream (MPEG-TS)
        else durSec = -1;                                                            // not known yet
        d.put("dur", durSec);
        emit(d);
    }

    /** Each track group is one choice (one language); the web side picks them by index in these lists. */
    private List<Tracks.Group> groups(int type) {
        List<Tracks.Group> out = new ArrayList<>();
        if (player == null) return out;
        for (Tracks.Group g : player.getCurrentTracks().getGroups()) {
            if (g.getType() == type && g.isSupported()) out.add(g);
        }
        return out;
    }

    private JSArray describe(List<Tracks.Group> list) {
        JSArray arr = new JSArray();
        for (Tracks.Group g : list) {
            Format f = g.getTrackFormat(0);
            JSObject t = new JSObject();
            t.put("label", f.label != null ? f.label : "");
            t.put("lang", f.language != null ? f.language : "");
            t.put("on", g.isSelected());
            arr.put(t);
        }
        return arr;
    }

    private void sendTracks() {
        if (player == null || session == 0) return;
        JSObject d = base("tracks");
        d.put("audio", describe(groups(C.TRACK_TYPE_AUDIO)));
        d.put("text", describe(groups(C.TRACK_TYPE_TEXT)));
        emit(d);
    }

    private void startTicker() {
        if (ticking) return;
        ticking = true;
        main.postDelayed(ticker, TICK_MS);
    }

    /* ---------------- methods for the web side ---------------- */

    @PluginMethod
    public void open(PluginCall call) {
        final String url = call.getString("url", "");
        final int s = call.getInt("s", 0);
        final double startAt = call.getDouble("startAt", 0.0);
        final boolean play = call.getBoolean("play", true);
        main.post(() -> {
            ensurePlayer();
            session = s;
            MediaItem.Builder item = new MediaItem.Builder().setUri(url);
            String lower = url.toLowerCase();
            if (lower.contains(".m3u8")) item.setMimeType(MimeTypes.APPLICATION_M3U8);
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .clearOverrides()
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                .build());
            if (startAt > 0) player.setMediaItem(item.build(), (long) (startAt * 1000));
            else player.setMediaItem(item.build()); // live streams start at the live edge
            player.setPlayWhenReady(play);
            player.prepare();
            view.setVisibility(View.VISIBLE);
            view.setKeepScreenOn(true);
            startTicker();
        });
        call.resolve();
    }

    @PluginMethod
    public void play(PluginCall call) {
        main.post(() -> {
            if (player == null) return;
            if (player.getPlaybackState() == Player.STATE_ENDED) player.seekTo(0);
            if (player.getPlaybackState() == Player.STATE_IDLE) player.prepare();
            player.setPlayWhenReady(true);
        });
        call.resolve();
    }

    @PluginMethod
    public void pause(PluginCall call) {
        main.post(() -> { if (player != null) player.setPlayWhenReady(false); });
        call.resolve();
    }

    @PluginMethod
    public void seek(PluginCall call) {
        final double t = call.getDouble("t", 0.0);
        main.post(() -> { if (player != null) player.seekTo((long) (t * 1000)); });
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(this::stopNow);
        call.resolve();
    }

    private void stopNow() {
        session = 0;
        if (player == null) return;
        player.stop();
        player.clearMediaItems();
        view.setVisibility(View.GONE);
        view.setKeepScreenOn(false);
    }

    @PluginMethod
    public void setAudio(PluginCall call) {
        final int index = call.getInt("index", 0);
        main.post(() -> select(C.TRACK_TYPE_AUDIO, index));
        call.resolve();
    }

    /** index -1 turns subtitles off */
    @PluginMethod
    public void setText(PluginCall call) {
        final int index = call.getInt("index", -1);
        main.post(() -> select(C.TRACK_TYPE_TEXT, index));
        call.resolve();
    }

    private void select(int type, int index) {
        if (player == null) return;
        List<Tracks.Group> list = groups(type);
        if (index < 0 || index >= list.size()) {
            if (type == C.TRACK_TYPE_TEXT) {
                player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                    .clearOverridesOfType(type).setTrackTypeDisabled(type, true).build());
            }
            return;
        }
        Tracks.Group g = list.get(index);
        List<Integer> all = new ArrayList<>();
        for (int i = 0; i < g.length; i++) if (g.isTrackSupported(i)) all.add(i);
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
            .setTrackTypeDisabled(type, false)
            .setOverrideForType(new TrackSelectionOverride(g.getMediaTrackGroup(), all))
            .build());
    }

    /** While the player buttons show, subtitles move up above them (like the TV version does). */
    @PluginMethod
    public void liftSubtitles(PluginCall call) {
        final boolean up = call.getBoolean("up", false);
        main.post(() -> {
            SubtitleView subs = view != null ? view.getSubtitleView() : null;
            // moved as a whole, so it also works for subtitles that carry their own position
            if (subs != null) subs.animate().translationY(up ? -0.2f * subs.getHeight() : 0f).setDuration(300).start();
        });
        call.resolve();
    }

    @PluginMethod
    public void exitApp(PluginCall call) {
        call.resolve();
        main.post(() -> getActivity().finish());
    }

    /* ---------------- app life cycle ---------------- */

    @Override
    protected void handleOnStop() {
        // another app came to the front: pause (the web side also saves the position)
        if (player != null) player.setPlayWhenReady(false);
    }

    @Override
    protected void handleOnDestroy() {
        main.removeCallbacks(ticker);
        if (player != null) {
            player.release();
            player = null;
        }
    }
}
