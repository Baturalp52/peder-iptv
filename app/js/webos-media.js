/*
 * LG webOS media service (luna://com.webos.media), used only on the TV.
 *
 * Why: the browser's own lists (video.audioTracks / video.textTracks) do not always show the audio tracks and
 * subtitles that are INSIDE a movie file (MKV / MP4). The TV's media player knows them, and tells about them
 * in its "sourceInfo" message. This file asks for that message and can switch tracks.
 *
 * Everything here fails quietly: if the TV does not answer, the player simply shows what the browser knows.
 * For checking on the TV: run `npm run tv:debug`, play a video, and type  PlayerDebug.tracks()  in the Console.
 */
var WebOSMedia = (function () {
  'use strict';

  function available() { return typeof window.PalmServiceBridge !== 'undefined'; }

  /** Calls a luna service. Returns the bridge (keep it to receive more answers; .cancel() to stop). */
  function call(method, params, onAnswer) {
    if (!available()) return null;
    try {
      var bridge = new window.PalmServiceBridge();
      bridge.onservicecallback = function (msg) {
        var d = null;
        try { d = JSON.parse(msg); } catch (e) { return; }
        if (onAnswer) onAnswer(d);
      };
      bridge.call('luna://com.webos.media/' + method, JSON.stringify(params || {}));
      return bridge;
    } catch (e) {
      return null;
    }
  }

  /** The program information of a "sourceInfo" message → { audio: [{index, lang}], subs: [{index, lang}] } */
  function parseSourceInfo(si) {
    var prog = (si && si.programInfo && si.programInfo[0]) || {};
    function list(arr) {
      return (arr || []).map(function (t, i) {
        return { index: t.index !== undefined ? t.index : i, lang: t.language || t.lang || '' };
      });
    }
    return { audio: list(prog.audioTrackInfo), subs: list(prog.subtitleTrackInfo) };
  }

  return {
    available: available,
    /** onInfo({audio, subs}, rawSourceInfo) is called when the TV describes the video. Returns a handle with stop(). */
    watch: function (mediaId, onInfo) {
      var bridge = call('subscribe', { mediaId: mediaId, subscribe: true }, function (d) {
        if (d && d.sourceInfo) onInfo(parseSourceInfo(d.sourceInfo), d.sourceInfo);
      });
      return { stop: function () { try { if (bridge) bridge.cancel(); } catch (e) { /* ignore */ } } };
    },
    selectAudio: function (mediaId, index) { call('selectTrack', { mediaId: mediaId, type: 'audio', index: index }); },
    selectSubtitle: function (mediaId, index) {
      call('selectTrack', { mediaId: mediaId, type: 'text', index: index });
      call('setSubtitleEnable', { mediaId: mediaId, enable: true });
    },
    subtitlesOff: function (mediaId) { call('setSubtitleEnable', { mediaId: mediaId, enable: false }); }
  };
})();
