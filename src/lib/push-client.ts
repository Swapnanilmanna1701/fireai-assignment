import { rpc } from "./supabase";
export async function registerDevice() {
  if (!window.isSecureContext)
    throw new Error("Notifications require an HTTPS connection.");
  const native = (
    window as Window & {
      Capacitor?: {
        isNativePlatform: () => boolean;
        Plugins: Record<string, unknown>;
      };
    }
  ).Capacitor;
  if (native?.isNativePlatform()) {
    const push = native.Plugins.PushNotifications as {
      requestPermissions: () => Promise<{ receive: string }>;
      register: () => Promise<void>;
      addListener: (
        event: string,
        callback: (value: { value: string }) => void,
      ) => Promise<{ remove: () => Promise<void> }>;
    };
    if (!push)
      throw new Error("Native push is not installed in this Android build");
    const permission = await push.requestPermissions();
    if (permission.receive !== "granted")
      throw new Error("Notification permission was not granted");
    await new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout>;
      let registration: { remove: () => Promise<void> } | undefined;
      let failure: { remove: () => Promise<void> } | undefined;
      const cleanup = () => {
        clearTimeout(timer);
        void registration?.remove();
        void failure?.remove();
      };
      timer = setTimeout(() => {
        cleanup();
        reject(new Error("Push registration timed out"));
      }, 20000);
      void (async () => {
        registration = await push.addListener("registration", (value) => {
          void rpc("register_push", {
            p_endpoint: value.value,
            p_subscription: { token: value.value },
            p_platform: "android",
          }).then(
            () => {
              cleanup();
              resolve();
            },
            (e) => {
              cleanup();
              reject(e);
            },
          );
        });
        failure = await push.addListener("registrationError", () => {
          cleanup();
          reject(new Error("Native push registration failed"));
        });
        await push.register();
      })().catch((e) => {
        cleanup();
        reject(e);
      });
    });
    return;
  }
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key)
    throw new Error("Ask the administrator to configure the push public key.");
  if (!("serviceWorker" in navigator) || !("PushManager" in window))
    throw new Error(
      "This browser does not support push. On iPhone, install Bhara first.",
    );
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error(
      "Allow notifications in your browser settings to continue.",
    );
  const registration = await navigator.serviceWorker.ready;
  const value = key.replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(
    atob(value + "=".repeat((4 - (value.length % 4)) % 4)),
    (c) => c.charCodeAt(0),
  );
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: bytes,
    }));
  await rpc("register_push", {
    p_endpoint: subscription.endpoint,
    p_subscription: subscription.toJSON(),
    p_platform: "web",
  });
}
