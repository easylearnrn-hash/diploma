/* Student photo: the portrait submitted with the admission application
 * (applications.payload.applicantPhotoUrl / applicantPhoto), the same source the Student ID Card uses.
 *   StudentPhoto.get(client, applicationId) -> Promise<string>   photo URL or data URL; '' when there is none
 *   StudentPhoto.apply(el, src)                                  shows it in an initials avatar (adds .has-photo once it loads)
 * Only the photo field is requested, never the whole application payload.
 */
(function () {
  var cache = {};

  function pick(row) {
    if (!row) return '';
    var p = row.payload || {};
    var list = [row.photo_url, row.photo_data, p.applicantPhotoUrl, p.applicantPhoto, p.applicantPhotoMeta && p.applicantPhotoMeta.url];
    for (var i = 0; i < list.length; i++) {
      var v = typeof list[i] === 'string' ? list[i].trim() : '';
      if (/^(https?:|data:image\/|blob:|\/|assets\/)/.test(v)) return v;
    }
    return '';
  }

  function query(client, id, select) {
    return client.from('applications').select(select).eq('id', id).maybeSingle().then(function (res) {
      if (res.error) throw res.error;
      return pick(res.data);
    });
  }

  function get(client, applicationId) {
    if (!client || !applicationId || applicationId === 'N/A') return Promise.resolve('');
    var key = String(applicationId);
    if (!cache[key]) {
      // The URL is small; the embedded image (up to ~1 MB) is fetched only when there is no URL
      cache[key] = query(client, key, 'photo_url:payload->>applicantPhotoUrl')
        .then(function (url) { return url || query(client, key, 'photo_data:payload->>applicantPhoto'); })
        .catch(function (e) { console.warn('Student photo unavailable:', (e && e.message) || e); delete cache[key]; return ''; });
    }
    return cache[key];
  }

  function apply(el, src) {
    if (!el || !src) return;
    var img = new Image();
    img.onload = function () {
      el.style.backgroundImage = 'url("' + src.replace(/"/g, '%22') + '")';
      el.classList.add('has-photo');
    };
    img.src = src;
  }

  window.StudentPhoto = { get: get, apply: apply };
})();
