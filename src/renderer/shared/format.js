// Format sizes, speeds, times, and file kinds for the renderer and Node tests.
(function (root) {
  function bytes(n) {
    if (!(n >= 0)) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(1) + ' GB';
  }

  // "4.2 / 6.8 MB" (both numbers in the unit of the total), or just "4.2 MB" when the total is unknown
  function progress(received, total) {
    if (!(total > 0)) return bytes(received);
    const total_s = bytes(total);
    const unit = total_s.split(' ')[1];
    const scale = { B: 1, KB: 1024, MB: 1048576, GB: 1073741824 }[unit];
    const r = unit === 'B' || unit === 'KB' ? Math.round(received / scale) : (received / scale).toFixed(1);
    return r + ' / ' + total_s;
  }

  function speed(bps) { return bps > 0 ? bytes(bps) + '/s' : ''; }

  function eta(seconds) {
    if (!isFinite(seconds) || seconds < 0) return '';
    const s = Math.ceil(seconds);
    if (s < 60) return s + 's left';
    if (s < 3600) return Math.ceil(s / 60) + 'm left';
    const h = Math.floor(s / 3600);
    return h + 'h ' + Math.ceil((s % 3600) / 60) + 'm left';
  }

  function ago(then, now) {
    const s = Math.max(0, ((now || Date.now()) - then) / 1000);
    if (s < 60) return 'Just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    return Math.floor(s / 86400) + 'd ago';
  }

  var KINDS = [
    [/\.(zip|rar|7z|tar|gz|bz2|xz|tgz)$/i, 'folder_zip', 'warning'],
    [/\.(csv|tsv|xls|xlsx|ods)$/i, 'table_chart', 'secondary'],
    [/\.(png|jpe?g|gif|webp|svg|bmp|ico|heic|avif)$/i, 'image', 'primary'],
    [/\.(mp4|mkv|mov|webm|avi|m4v)$/i, 'movie', 'primary'],
    [/\.(mp3|wav|flac|ogg|m4a|aac)$/i, 'audio_file', 'primary'],
    [/\.(md|markdown)$/i, 'markdown', 'primary'],
    [/\.(js|ts|json|html?|css|py|java|c|cpp|cs|go|rs|sh|xml|ya?ml)$/i, 'code', 'secondary'],
  ];
  // icon name and colour role for a file name
  function kind(name) {
    for (var i = 0; i < KINDS.length; i += 1) if (KINDS[i][0].test(name)) return { icon: KINDS[i][1], tint: KINDS[i][2] };
    return { icon: 'description', tint: 'primary' };
  }

  var api = { bytes: bytes, progress: progress, speed: speed, eta: eta, ago: ago, kind: kind };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.fmt = api;
})(typeof window !== 'undefined' ? window : globalThis);
