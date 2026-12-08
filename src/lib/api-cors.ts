export function cors(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") ?? "";
  return [
    "capacitor://localhost",
    "http://localhost",
    "https://localhost",
  ].includes(origin)
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        Vary: "Origin",
      }
    : {};
}
