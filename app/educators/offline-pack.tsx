"use client";

import { useEffect, useState } from "react";

export function OfflinePack() {
  const [ready, setReady] = useState<boolean>();
  useEffect(() => {
    let closed = false;
    const channel = new MessageChannel();
    const finish = (ok: boolean) => {
      if (!closed) setReady(ok);
      closed = true;
      channel.port1.close();
      clearTimeout(timeout);
    };
    const timeout = setTimeout(() => finish(false), 30000);
    channel.port1.onmessage = event => finish(event.data === true);
    async function prepare() {
      if (!("serviceWorker" in navigator)) return finish(false);
      const path = `/sw.js?v=${process.env.NEXT_PUBLIC_APP_VERSION ?? "0"}-${process.env.NEXT_PUBLIC_BUILD_ID ?? "local"}`;
      if (!navigator.onLine) {
        const key = "breach-command-" + path.split("?v=")[1];
        return finish(await caches.has(key) && !!(await (await caches.open(key)).match("/educators")));
      }
      await navigator.serviceWorker.register(path);
      const registration = await navigator.serviceWorker.ready;
      if (closed) return;
      if (!registration.active || registration.active.scriptURL !== new URL(path, location.href).href) return finish(false);
      registration.active.postMessage("cache-educators", [channel.port2]);
    }
    void prepare().catch(() => finish(false));
    return () => { closed = true; finish(false); };
  }, []);
  return <p role="status">{ready === undefined ? "Preparing the educator pack…" : ready ? "Educator pack ready offline. Save observations separately." : "Offline availability unconfirmed. Reload while online before travelling."}</p>;
}
