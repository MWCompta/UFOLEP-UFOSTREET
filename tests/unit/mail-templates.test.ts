import { describe, expect, it } from "vitest";
import {
  accessRequestDecisionEmail,
  escapeHtml,
  newAccessRequestEmail,
} from "@/lib/mail/templates";

const base = {
  requesterName: "Léa Martin",
  requesterEmail: "lea@example.org",
  committeeName: "Comité 35",
  functionTitle: "Animatrice",
  message: null,
  reviewUrl: "https://app.test/admin/demandes",
};

describe("newAccessRequestEmail", () => {
  it("met le comité dans l'objet, et l'e-mail et le lien dans le texte", () => {
    const m = newAccessRequestEmail(base);
    expect(m.subject).toContain("Comité 35");
    expect(m.text).toContain("lea@example.org");
    expect(m.text).toContain(base.reviewUrl);
  });
  it("échappe le HTML des valeurs interpolées", () => {
    const m = newAccessRequestEmail({
      ...base,
      requesterName: `"><b>x</b>`,
      message: `<script>alert('x')</script>`,
    });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(m.html).not.toContain(`"><b>`);
    expect(m.text).toContain("<script>alert('x')</script>");
  });
});

describe("accessRequestDecisionEmail", () => {
  it("inclut la remarque dans le texte d'un refus", () => {
    const m = accessRequestDecisionEmail({
      approved: false,
      committeeName: "Comité 35",
      note: "Hors réseau",
      appUrl: "https://app.test",
    });
    expect(m.text).toContain("Hors réseau");
    expect(m.subject).toContain("refusée");
  });
  it("indique l'acceptation", () => {
    const m = accessRequestDecisionEmail({ approved: true, committeeName: "C", note: null, appUrl: "https://a" });
    expect(m.subject).toContain("acceptée");
  });
});

describe("escapeHtml", () => {
  it("échappe & < > \" '", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});
