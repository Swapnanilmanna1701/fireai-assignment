export function emailFailureMessage(error: unknown): string {
  const failure = error && typeof error === "object" ? error as { code?: unknown; status?: unknown; name?: unknown; message?: unknown } : {};
  const message = typeof failure.message === "string" ? failure.message : "";
  const missing = /^(EMAIL_FROM|SMTP_HOST|SMTP_USER|SMTP_PASSWORD) is not configured$/.exec(message);
  if (missing) return `${missing[1]} is missing on this server. Set it in the hosting environment and redeploy.`;
  if (message === "Install nodemailer for SMTP email delivery")
    return "The deployed server could not load nodemailer. Install the SMTP dependency and redeploy.";
  if (message === "Set the owner notification email") return message;

  // Never return raw provider messages: they may contain credentials or tenant details.
  let reason = "Email submission could not be confirmed. Check mail settings.";
  switch (failure.code) {
    case "EAUTH":
      reason = "SMTP authentication failed (EAUTH). Check the deployed SMTP_USER and SMTP_PASSWORD; Gmail requires an App Password.";
      break;
    case "EDNS":
      reason = "SMTP hostname lookup failed (EDNS). Check SMTP_HOST and the hosting server's DNS access.";
      break;
    case "ECONNECTION":
    case "ESOCKET":
      reason = `SMTP connection failed (${failure.code}). Check SMTP_HOST, SMTP_PORT and outbound SMTP access from the hosting server.`;
      break;
    case "ETIMEDOUT":
      reason = "SMTP connection or response timed out (ETIMEDOUT). Check SMTP_HOST, SMTP_PORT and outbound SMTP access from the hosting server.";
      break;
    case "ETLS":
      reason = "SMTP TLS negotiation failed (ETLS). Check the SMTP host, port and certificate configuration.";
      break;
    case "EENVELOPE":
      reason = "SMTP rejected the sender or recipient (EENVELOPE). Check EMAIL_FROM, the tenant email and the provider's sending restrictions.";
      break;
    case "EMESSAGE":
      reason = "SMTP could not submit the message (EMESSAGE). Check the provider's message and sending limits.";
      break;
  }
  if (typeof failure.status === "number" && Number.isInteger(failure.status) && failure.status >= 400 && failure.status <= 599) {
    reason = `Resend rejected the request (HTTP ${failure.status}). ` + (failure.status === 401
      ? "Check the deployed RESEND_API_KEY."
      : failure.status === 403
        ? "Check the verified sender domain, test-recipient restrictions and API key permissions."
        : failure.status === 429
          ? "Check the account's sending quota and rate limit."
          : "Check the request in the Resend dashboard.");
    reason += " RESEND_API_KEY selects Resend instead of Gmail SMTP.";
  } else if (failure.name === "TimeoutError" || failure.name === "AbortError") {
    reason = "The email provider request timed out before acceptance could be confirmed.";
  } else if (message === "Provider returned no email receipt") {
    reason = "The email provider returned no email receipt; acceptance could not be confirmed.";
  }
  return `${reason} Check the sender's Sent folder or provider activity before retrying.`;
}
