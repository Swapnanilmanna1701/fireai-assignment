import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshIntervalMs, startAutoRefresh } from "../src/lib/auto-refresh";

let browser: EventTarget;
let page: EventTarget & { visibilityState: string };
let connection: { onLine: boolean };
let stop: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  browser = Object.assign(new EventTarget(), { setInterval, clearInterval });
  page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  connection = { onLine: true };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", page);
  vi.stubGlobal("navigator", connection);
});
afterEach(() => {
  stop?.();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("automatic record refresh", () => {
  it("refreshes every 30 seconds and resumes on focus, visibility and reconnection", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    stop = startAutoRefresh(refresh);
    await vi.advanceTimersByTimeAsync(refreshIntervalMs);
    expect(refresh).toHaveBeenCalledTimes(1);
    browser.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    browser.dispatchEvent(new Event("online"));
    expect(refresh).toHaveBeenCalledTimes(4);
  });
  it("does not poll hidden or offline pages", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    stop = startAutoRefresh(refresh);
    page.visibilityState = "hidden";
    await vi.advanceTimersByTimeAsync(refreshIntervalMs);
    browser.dispatchEvent(new Event("focus"));
    page.visibilityState = "visible";
    connection.onLine = false;
    await vi.advanceTimersByTimeAsync(refreshIntervalMs);
    page.dispatchEvent(new Event("visibilitychange"));
    expect(refresh).not.toHaveBeenCalled();
    connection.onLine = true;
    browser.dispatchEvent(new Event("online"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it("avoids overlapping requests and keeps polling after a failure", async () => {
    let finish!: () => void;
    const refresh = vi.fn().mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }))
      .mockRejectedValueOnce(new Error("temporary failure")).mockResolvedValue(undefined);
    stop = startAutoRefresh(refresh);
    browser.dispatchEvent(new Event("focus"));
    browser.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(refreshIntervalMs * 2);
    expect(refresh).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(refreshIntervalMs * 2);
    expect(refresh).toHaveBeenCalledTimes(3);
  });
  it("removes timers and listeners when the signed-in session ends", async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    stop = startAutoRefresh(refresh);
    stop();
    browser.dispatchEvent(new Event("online"));
    browser.dispatchEvent(new Event("focus"));
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(refreshIntervalMs * 2);
    expect(refresh).not.toHaveBeenCalled();
  });
});
