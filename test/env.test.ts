import { describe, expect, it } from "vitest";
import { mailEnv } from "../src/env.js";

describe("mailEnv", () => {
  it("ist undefined, solange nichts gesetzt ist", () => {
    expect(mailEnv({})).toBeUndefined();
  });

  it("liest Empfänger kommagetrennt", () => {
    expect(mailEnv({ RESEND_API_KEY: "re_x", MAIL_FROM: "R <r@example.ch>", MAIL_TO: "a@example.ch, b@example.ch" })).toEqual({
      RESEND_API_KEY: "re_x",
      MAIL_FROM: "R <r@example.ch>",
      MAIL_TO: ["a@example.ch", "b@example.ch"],
    });
  });

  it("meldet unvollständige oder ungültige Konfiguration", () => {
    expect(() => mailEnv({ RESEND_API_KEY: "re_x" })).toThrow(/MAIL_FROM/);
    expect(() => mailEnv({ RESEND_API_KEY: "re_x", MAIL_FROM: "r@example.ch", MAIL_TO: "keine-mail" })).toThrow(/MAIL_TO/);
  });
});
