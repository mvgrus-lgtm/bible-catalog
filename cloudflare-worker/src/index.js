const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store"
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (request.method !== "GET") {
      return new Response("Method not allowed", { status: 405, headers: CORS_HEADERS });
    }

    const path = url.searchParams.get("path") || "";
    const filename = url.searchParams.get("filename") || "Файл";
    if (!path.startsWith("/") || path.split("/").includes("..")) {
      return new Response("Invalid file path", { status: 400, headers: CORS_HEADERS });
    }

    try {
      const api = new URL("https://cloud-api.yandex.net/v1/disk/public/resources/download");
      api.searchParams.set("public_key", env.PUBLIC_KEY);
      api.searchParams.set("path", path);
      const linkResponse = await fetch(api, { redirect: "follow" });
      if (!linkResponse.ok) {
        return new Response("Yandex Disk could not create a download link (" + linkResponse.status + ")", {
          status: 502,
          headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" }
        });
      }
      const linkData = await linkResponse.json();
      if (!linkData.href) {
        return new Response("Yandex Disk did not return a download link", {
          status: 502,
          headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" }
        });
      }

      const fileResponse = await fetch(linkData.href, { redirect: "follow" });
      if (!fileResponse.ok || !fileResponse.body) {
        return new Response("Yandex Disk file request failed (" + fileResponse.status + ")", {
          status: 502,
          headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" }
        });
      }

      const fallbackName = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_") || "download";
      const headers = new Headers(CORS_HEADERS);
      headers.set("Content-Type", fileResponse.headers.get("Content-Type") || "application/octet-stream");
      headers.set("Content-Disposition", 'attachment; filename="' + fallbackName + '"; filename*=UTF-8\'\'' + encodeURIComponent(filename));
      headers.set("X-Content-Type-Options", "nosniff");
      return new Response(fileResponse.body, { status: 200, headers });
    } catch (error) {
      return new Response("Download failed: " + (error && error.message ? error.message : "unknown error"), {
        status: 502,
        headers: { ...CORS_HEADERS, "Content-Type": "text/plain; charset=utf-8" }
      });
    }
  }
};
