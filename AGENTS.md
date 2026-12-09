# Private prompt history

- Append each new user-authored message to `CODEX_PROMPTS.txt` before working on it, including follow-up questions and corrections. Preserve its wording and order.
- Record the date in Asia/Kolkata. For recovered messages without timestamps, label the recovery date instead of inventing message dates. Do not duplicate already recorded messages during a resumed task.
- Do not log injected environment context, tool output, or assistant replies. Redact credentials and secret values if a user includes them.
- Keep `/CODEX_PROMPTS.txt` excluded by `.gitignore`. Never stage, commit, push, or include its contents in generated app assets.
