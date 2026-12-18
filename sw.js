/**
 * Service worker Sulung Connect (GitHub Pages).
 * - Hanya menyimpan "kulit" aplikasi (index.html, manifest, logo) di GitHub Pages.
 * - Strategi NETWORK-FIRST: selalu ambil versi terbaru dari internet;
 *   cache hanya dipakai kalau HP sedang offline.
 * - Isi aplikasi (Google Apps Script) TIDAK disentuh / tidak di-cache.
 *
 * Kalau suatu saat mengganti file di GitHub dan ingin memaksa semua HP
 * membuang cache lama, cukup naikkan angka versi di CACHE_NAME (v2 -> v3).
 */
const CACHE_NAME = "sulung-connect-shell-v10";
const APP_SHELL = [
  "/",
  "/index.html",
  "/manifest.json",
  "/logo-192.png",
  "/logo-512.png",
  "/apple-touch-icon.png",
  "/tv.html",
  "/tv-vip.html",
  "/tv-inti.js",
  "/mp4box.all.min.js",
  "/greeting-latar-potret.jpg",
  "/greeting-latar-lanskap.jpg",
  "/greeting-logotype.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // Satu per satu: berkas yang belum diunggah (404) tidak boleh menggagalkan pemasangan service worker
      .then((cache) => Promise.all(APP_SHELL.map((u) => cache.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        // Hanya buang cache LAMA milik service worker ini (awalan "sulung-"). Cache lain, mis. gambar
        // layar TV ("tv-gambar-..."), tidak boleh ikut terhapus.
        keys.filter((key) => key.indexOf("sulung-") === 0 && key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Hanya file di GitHub Pages; request ke Google dibiarkan lewat apa adanya.
  if (url.origin !== self.location.origin) return;
  // Pemeriksaan jaringan layar TV (/manifest.json?ping=...) jangan disimpan: URL-nya berbeda tiap kali dan cache akan membengkak.
  if (url.pathname === "/manifest.json" && url.search.indexOf("ping=") !== -1) return;
  // Video slide layar TV: disajikan dari Cache Storage ("tv-gambar-...") lewat alamat biasa /tv-video/<kunci>.mp4, lengkap dengan Range.
  if (url.pathname.indexOf("/tv-video/") === 0) { event.respondWith(layaniVideoTv(req, url)); return; }
  // Berkas video (mis. jaga.mp4, penjaga screensaver TV) diputar lewat permintaan Range; jangan dicegat / disimpan di sini.
  if (/\.(mp4|webm)$/i.test(url.pathname)) return;

  event.respondWith(
    fetch(req, { cache: "no-store" })
      .then((res) => {
        // Simpan salinan terbaru untuk cadangan saat offline
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => hit || (req.mode === "navigate" ? caches.match("/index.html") : undefined))
      )
  );
});

async function layaniVideoTv(req, url) {
  try {
    const kunci = decodeURIComponent(url.pathname.slice("/tv-video/".length).replace(/\.mp4$/, ""));
    const hit = await caches.match(new Request(self.location.origin + "/tv-gambar/" + encodeURIComponent(kunci)));
    if (!hit) return new Response("", { status: 404 });
    const blob = await hit.blob(), size = blob.size, range = req.headers.get("range");
    const kepala = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes" };
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range);
      if (m) {
        let s = m[1] ? parseInt(m[1], 10) : 0, e = m[2] ? parseInt(m[2], 10) : size - 1;
        if (!m[1] && m[2]) { s = Math.max(0, size - parseInt(m[2], 10)); e = size - 1; }
        e = Math.min(e, size - 1);
        if (s > e || s >= size) return new Response("", { status: 416, headers: { "Content-Range": "bytes */" + size } });
        kepala["Content-Range"] = "bytes " + s + "-" + e + "/" + size; kepala["Content-Length"] = String(e - s + 1);
        return new Response(blob.slice(s, e + 1), { status: 206, headers: kepala });
      }
    }
    kepala["Content-Length"] = String(size);
    return new Response(blob, { status: 200, headers: kepala });
  } catch (err) { return new Response("", { status: 500 }); }
}
