// site-inbox — Schnittstelle für die Benachrichtigung über neue Anfragen.
//
// TODO(P1-01, wartet auf Owner-Entscheidung Mailweg): Es gibt bewusst KEINE
// Implementierung. Anbieter, Absenderadresse, AVV und Inhalt der Mail sind
// offen. Bis dahin ruft der Handler keinen Notifier auf (`deps.notifier`
// bleibt undefined), `site_inquiries.notified_at` bleibt NULL, und die
// Anfrage ist ausschließlich im Dashboard (/app/anfragen) sichtbar.
//
// Wer den Mailweg umsetzt: Implementierung dieses Interfaces in einer
// eigenen Datei, in index.ts übergeben, `notified_at` nach Erfolg setzen.
// Personenbezogene Inhalte der Anfrage gehören nicht in Logs.

export interface InquiryNotification {
  inquiryId: string;
  tenantId: string;
  websiteProjectId: string;
  formKind: 'contact-form' | 'booking';
  receivedAt: string;
}

export interface InquiryNotifier {
  /** Wirft nie; ein Fehler darf die gespeicherte Anfrage nicht gefährden. */
  notify(n: InquiryNotification): Promise<{ sent: boolean; reason?: string }>;
}
