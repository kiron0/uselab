// Commander includes rejected arguments verbatim in several error messages.
export function diagnostic(message: string) {
  return message
    .replace(/https?:\/\/[^\s]+/gi, "[redacted URL]")
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "�");
}
