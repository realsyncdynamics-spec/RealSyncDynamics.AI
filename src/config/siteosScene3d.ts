/**
 * Schalter für den Baustein „3D-Bühne“ (`scene3d`) im Landingpage-Builder (P1-02).
 *
 * Default = aus. Erst `VITE_SITEOS_SCENE3D=on` im Build zeigt den Baustein in
 * der Bausteinliste des Editors. Grund: Der Server nimmt `scene3d` erst an,
 * wenn die Edge Function `siteos` mit dem neuen Kern ausgerollt ist — vorher
 * würde ein eingefügter Block beim Speichern als `block.unknown-kind`
 * abgewiesen. Gespeicherte Bühnen bleiben unabhängig vom Schalter sichtbar
 * und bearbeitbar; der Schalter steuert nur das Einfügen.
 */
const raw = (import.meta.env?.VITE_SITEOS_SCENE3D ?? 'off').toString().toLowerCase();

export const SITEOS_SCENE3D_ENABLED: boolean = raw === 'on' || raw === 'true' || raw === '1';
