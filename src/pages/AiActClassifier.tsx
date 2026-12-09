import { useState } from 'react';
import { LegalDisclaimer } from '../components/LegalDisclaimer';
import { ConfidenceScore } from '../components/ConfidenceScore';
import {
  REGISTRY,
  getUseCase,
  getCategory,
  getObligation,
  getPhase,
  obligationsByPhase,
  aggregateObligations,
  aggregateSeverity,
  type AnnexIIIUseCase,
  type Severity,
  type Effort,
} from '../lib/ai-act/registry';
import { downloadMarkdown } from '../lib/ai-act/export';
import {
  extractSignalsLocal,
  extractSignalsLLM,
  matchedUseCases as matchedFromSignals,
  type ExtractionResult,
} from '../lib/ai-act/signal-extraction';
import { useTenant } from '../core/access/TenantProvider';
import {
  createRiskInventory,
  type Severity as InventorySeverity,
} from '../features/governance/aiActRiskInventoryApi';
import { getSupabaseUrl } from '../lib/supabaseUrl';
import '../styles/light-v3.css';

/**
 * /ai-act-klassifikator — registry-backed EU-AI-Act-Risiko-Klassifikator.
 *
 * Quelle: src/rules/annex-iii.json (Annex III + Art. 5-Overlays + Art. 50
 * Disclosure-Pflichten).
 *
 * Flow (deterministisch, keine LLM-Calls):
 *   1. Optional: System-Name eingeben
 *   2. 14 Trigger-Fragen — jede mappt auf 1+ Annex-III-Use-Cases
 *   3. Result-Seite: höchste Severity + matched Use-Cases mit Pflichten,
 *      Normen-Referenzen, Beispielen und Carve-Outs
 *
 * Adaptive Question-Flow (nur Sub-Fragen wenn Top-Level-Kategorie aktiv) ist
 * für MVP-Slice P3 vorgesehen, hier noch linear.
 */

interface QuestionDef {
  id: string;
  text: string;
  matchUseCases: string[];
  /** Art. 5 Verbots-Trigger ohne Annex-III-Use-Case (z.B. Social Scoring) */
  prohibited?: { norm: string; rationale: string };
  /** Art. 50 Transparenz-Trigger ohne High-Risk-Use-Case (z.B. Chatbot, Deepfake) */
  limited?: { norm: string; rationale: string };
  /**
   * Transversale Frage — wird unabhängig von Kategorie-Auswahl immer gestellt.
   * Für Chatbot, synthetische Medien, Art-5-Verbots-Praktiken die Sektor-übergreifend
   * relevant sind.
   */
  transversal?: true;
}

// 14 Fragen die alle 8 Annex-III-Kategorien abfragen + 3 reine Limited-/Prohibited-Trigger.
const QUESTIONS: QuestionDef[] = [
  {
    id: 'q_biometric_id',
    text: 'Identifiziert Ihr System Personen biometrisch aus der Distanz (Gesicht, Stimme, Iris) — z.B. nachträgliche Video-Auswertung oder Datenbank-Abgleich?',
    matchUseCases: ['biometric_remote_identification'],
  },
  {
    id: 'q_biometric_cat',
    text: 'Kategorisiert Ihr System Personen anhand biometrischer Merkmale (Alter, Geschlecht, demografische Gruppe)?',
    matchUseCases: ['biometric_categorisation'],
  },
  {
    id: 'q_emotion',
    text: 'Erkennt Ihr System Emotionen aus Mimik, Stimme oder Körperhaltung — z.B. am Arbeitsplatz, in Bildung oder Customer-Service?',
    matchUseCases: ['emotion_recognition'],
  },
  {
    id: 'q_critical_infra',
    text: 'Wird das System als Sicherheitskomponente in kritischer Infrastruktur eingesetzt (Strom, Wasser, Gas, Verkehr)?',
    matchUseCases: ['critical_infrastructure_safety'],
  },
  {
    id: 'q_education_admission',
    text: 'Entscheidet das System über Zugang, Aufnahme oder Zuweisung zu Bildungseinrichtungen?',
    matchUseCases: ['education_admission'],
  },
  {
    id: 'q_education_eval',
    text: 'Bewertet das System Lernergebnisse, Prüfungen oder beaufsichtigt Online-Tests (Proctoring)?',
    matchUseCases: ['education_evaluation'],
  },
  {
    id: 'q_employment_recruiting',
    text: 'Filtert, rankt oder bewertet das System Bewerbungen — z.B. CV-Screening, Video-Interview-Analyse, AI-gestützte Job-Ad-Selektion?',
    matchUseCases: ['employment_recruiting'],
  },
  {
    id: 'q_employment_workforce',
    text: 'Trifft oder unterstützt das System Entscheidungen über Beförderung, Kündigung, Aufgabenverteilung oder Performance-Bewertung?',
    matchUseCases: ['employment_workforce_management'],
  },
  {
    id: 'q_public_benefits',
    text: 'Wird das System von einer öffentlichen Stelle eingesetzt um über Sozialleistungen, Jobcenter-Maßnahmen oder Wohngeld zu entscheiden?',
    matchUseCases: ['essential_services_public_benefits'],
  },
  {
    id: 'q_credit_scoring',
    text: 'Bewertet das System Kreditwürdigkeit, Bonität oder Underwriting natürlicher Personen (Konsum-Kredit, Hypothek, BNPL)?',
    matchUseCases: ['essential_services_credit_scoring'],
  },
  {
    id: 'q_insurance',
    text: 'Bewertet das System Risiken oder berechnet Preise für Lebens- oder Krankenversicherungen?',
    matchUseCases: ['essential_services_insurance_risk'],
  },
  {
    id: 'q_law_enforcement',
    text: 'Wird das System von Strafverfolgungsbehörden für Profiling, Crime-Analytics oder Beweis-Bewertung eingesetzt?',
    matchUseCases: ['law_enforcement_profiling'],
  },
  {
    id: 'q_migration',
    text: 'Wird das System in Migrations-, Visum- oder Asylverfahren oder Grenzkontrollen eingesetzt?',
    matchUseCases: ['migration_visa_asylum'],
  },
  {
    id: 'q_justice_election',
    text: 'Unterstützt das System Justizbehörden bei Urteilsfindung — oder wird es zur Beeinflussung von Wahlen oder Wähler-Verhalten eingesetzt?',
    matchUseCases: ['justice_judicial_assistance'],
  },
  // Transversale Trigger — Kategorie-übergreifend, immer abgefragt.
  {
    id: 'q_chatbot',
    text: 'Interagiert das System direkt mit Endnutzern (Chatbot, Voice-Assistant, AI-Avatar)?',
    matchUseCases: [],
    transversal: true,
    limited: {
      norm: 'AI Act Art. 50 Abs. 1',
      rationale: 'User müssen wissen dass sie mit einer KI interagieren — Disclosure-Pflicht.',
    },
  },
  {
    id: 'q_synthetic_media',
    text: 'Generiert das System synthetische Bilder, Audio, Video oder Text (Deepfakes, AI-generated content)?',
    matchUseCases: [],
    transversal: true,
    limited: {
      norm: 'AI Act Art. 50 Abs. 2 + 4',
      rationale: 'Output muss als KI-erzeugt markiert werden (machine-readable + sichtbar bei Deepfakes).',
    },
  },
  {
    id: 'q_prohibited_manipulation',
    text: 'Nutzt das System unterschwellige Manipulation, ausnutzt Schwachstellen vulnerabler Gruppen, oder macht Social Scoring durch öffentliche Stellen?',
    matchUseCases: [],
    transversal: true,
    prohibited: {
      norm: 'AI Act Art. 5 Abs. 1 lit. a-c',
      rationale: 'Vollständig verbotene KI-Praktiken — Einsatz in EU untersagt seit 2. Februar 2025.',
    },
  },
];

/**
 * Welche Annex-III-Kategorien adressiert eine Frage?
 * Aus der Registry abgeleitet via matchUseCases → use_case.category.
 */
function categoriesForQuestion(q: QuestionDef): string[] {
  if (q.transversal) return [];
  const cats = new Set<string>();
  for (const ucId of q.matchUseCases) {
    const uc = getUseCase(ucId);
    if (uc) cats.add(uc.category);
  }
  return [...cats];
}

/**
 * Filtert Fragen nach gewählten Kategorien.
 * Transversale Fragen werden immer eingeschlossen.
 */
function filterQuestions(selectedCats: Set<string>): QuestionDef[] {
  return QUESTIONS.filter((q) => {
    if (q.transversal) return true;
    const qCats = categoriesForQuestion(q);
    return qCats.some((c) => selectedCats.has(c));
  });
}

interface ClassificationResult {
  severity: Severity;
  matchedUseCases: AnnexIIIUseCase[];
  prohibitedTriggers: { norm: string; rationale: string }[];
  limitedTriggers: { norm: string; rationale: string }[];
  hasProhibitedOverlay: boolean;
}

function classify(answers: Record<string, boolean>): ClassificationResult {
  const matchedIds = new Set<string>();
  const prohibitedTriggers: ClassificationResult['prohibitedTriggers'] = [];
  const limitedTriggers: ClassificationResult['limitedTriggers'] = [];

  for (const q of QUESTIONS) {
    if (answers[q.id] !== true) continue;
    for (const ucId of q.matchUseCases) matchedIds.add(ucId);
    if (q.prohibited) prohibitedTriggers.push(q.prohibited);
    if (q.limited)    limitedTriggers.push(q.limited);
  }

  const matchedUseCases = [...matchedIds].map(getUseCase).filter(Boolean) as AnnexIIIUseCase[];
  const sev = aggregateSeverity([...matchedIds]);

  let severity: Severity;
  if (prohibitedTriggers.length > 0) {
    severity = 'prohibited';
  } else if (sev.highest === 'high') {
    severity = 'high';
  } else if (limitedTriggers.length > 0) {
    severity = 'limited';
  } else {
    severity = 'limited'; // "minimal" gibts in der Registry-Severity nicht — wir mappen auf "limited" nur falls Trigger
    // Wenn gar nichts matched: zeigen wir als Severity 'limited' aber mit Hinweis "minimal/keine Pflicht"
    if (matchedUseCases.length === 0 && limitedTriggers.length === 0) {
      severity = 'limited'; // Workaround — siehe ResultPanel: zeigt "minimal" wenn matchedUseCases leer
    }
  }

  return {
    severity,
    matchedUseCases,
    prohibitedTriggers,
    limitedTriggers,
    hasProhibitedOverlay: sev.hasProhibitedOverlay,
  };
}

function confidenceFor(result: ClassificationResult, answeredCount: number): number {
  if (result.prohibitedTriggers.length > 0) return 90;
  if (result.matchedUseCases.length >= 2) return 85;
  if (result.matchedUseCases.length === 1) return 78;
  if (result.limitedTriggers.length > 0) return 75;
  if (answeredCount === QUESTIONS.length) return 70;
  return 60;
}

const STYLE = {
  page: { minHeight: '100vh', background: 'var(--rt-bg)', color: 'var(--rt-fg-0)', fontFamily: 'var(--font-rs-ui, Inter, sans-serif)', padding: '2rem' } as React.CSSProperties,
  container: { maxWidth: 760, margin: '0 auto' } as React.CSSProperties,
  card: { border: '1px solid var(--rt-line-strong)', borderRadius: 4, padding: '2rem' } as React.CSSProperties,
  label: { display: 'block', fontSize: '0.7rem', color: 'var(--rt-fg-2)', marginBottom: '0.3rem', textTransform: 'uppercase' as const, letterSpacing: '0.05em' },
  input: { width: '100%', background: 'var(--rt-surface)', border: '1px solid var(--rt-line-strong)', borderRadius: 4, padding: '0.6rem 0.75rem', color: 'var(--rt-fg-0)', fontSize: '0.875rem', boxSizing: 'border-box' as const },
  btn: { padding: '1rem', border: '1px solid var(--rt-line-strong)', borderRadius: 4, background: 'transparent', color: 'var(--rt-fg-0)', fontSize: '1rem', cursor: 'pointer', fontWeight: 600 },
};

type Stage = 'category_select' | 'questions';

export function AiActClassifier() {
  const [stage, setStage] = useState<Stage>('category_select');
  const [selectedCats, setSelectedCats] = useState<Set<string>>(new Set());
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const [step, setStep] = useState(0);
  const [system, setSystem] = useState('');
  const [done, setDone] = useState(false);
  const [description, setDescription] = useState('');
  const [extractionResult, setExtractionResult] = useState<ExtractionResult | null>(null);
  const [extracting, setExtracting] = useState(false);

  async function runExtraction() {
    if (!description.trim()) return;
    setExtracting(true);
    try {
      const supabaseUrl = getSupabaseUrl();
      const result = supabaseUrl
        ? await extractSignalsLLM(description, supabaseUrl)
        : extractSignalsLocal(description);
      setExtractionResult(result);
      // Pre-select suggested categories
      if (result.suggestedCategories.length > 0) {
        setSelectedCats(new Set(result.suggestedCategories));
      }
    } finally {
      setExtracting(false);
    }
  }

  // Frage-Liste neu berechnen wenn Kategorien wechseln (auch wenn man später
  // zurückgeht und Auswahl ändert).
  const filteredQuestions = filterQuestions(selectedCats);

  function toggleCategory(catId: string) {
    setSelectedCats((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId);
      else next.add(catId);
      return next;
    });
  }

  function startQuestions() {
    setStep(0);
    setAnswers({});
    setStage('questions');
  }

  function backToCategories() {
    setStage('category_select');
    setStep(0);
    setAnswers({});
  }

  function answer(id: string, val: boolean) {
    const next = { ...answers, [id]: val };
    setAnswers(next);
    if (step < filteredQuestions.length - 1) setStep(step + 1);
    else setDone(true);
  }

  if (done) {
    const result = classify(answers);
    return (
      <div className="rs-tool" style={STYLE.page}>
        <div style={STYLE.container}>
          <Header />
          <ResultPanel system={system} result={result} answeredCount={Object.keys(answers).length} />
        </div>
      </div>
    );
  }

  if (stage === 'category_select') {
    return (
      <div className="rs-tool" style={STYLE.page}>
        <div style={STYLE.container}>
          <Header />
          <div style={STYLE.card}>
            <div style={{ marginBottom: '1.5rem' }}>
              <label style={STYLE.label}>Ihr KI-System (optional)</label>
              <input
                value={system}
                onChange={(e) => setSystem(e.target.value)}
                placeholder="z.B. ATS mit ML-CV-Ranking"
                style={STYLE.input}
              />
            </div>

            <div style={{ marginBottom: '1.5rem' }}>
              <label style={STYLE.label}>System-Beschreibung (optional, für automatische Vorauswahl)</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="z.B. 'Wir betreiben ein ATS das Bewerbungen mit ML rankt und Empfehlungen für HR-Manager liefert.'"
                rows={3}
                style={{ ...STYLE.input, fontFamily: 'inherit', resize: 'vertical', minHeight: 70 }}
              />
              <div style={{ marginTop: '0.5rem', display: 'flex', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between' }}>
                <button
                  type="button"
                  onClick={() => void runExtraction()}
                  disabled={extracting || description.trim().length < 10}
                  style={{
                    padding: '0.4rem 0.9rem',
                    background: 'transparent',
                    border: '1px solid var(--rt-line-strong)',
                    color: extracting || description.trim().length < 10 ? 'var(--rt-fg-3)' : 'var(--rt-fg-1)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: extracting || description.trim().length < 10 ? 'not-allowed' : 'pointer',
                    borderRadius: 2,
                  }}
                >
                  {extracting ? '⏳ Analysiere…' : '🔍 Kategorien vorschlagen'}
                </button>
                {extractionResult && (
                  <span style={{ fontSize: '0.7rem', color: 'var(--rt-fg-2)' }}>
                    {extractionResult.matches.length} Use-Case{extractionResult.matches.length === 1 ? '' : 's'} matched · Quelle: <code>{extractionResult.source}</code>
                  </span>
                )}
              </div>
              {extractionResult?.hint && (
                <div style={{ marginTop: '0.5rem', padding: '0.5rem 0.75rem', background: 'var(--rt-surface-2)', border: '1px solid var(--rt-line-strong)', fontSize: '0.75rem', color: 'var(--rt-fg-1)', borderRadius: 2 }}>
                  ℹ {extractionResult.hint}
                </div>
              )}
              {extractionResult && extractionResult.matches.length > 0 && (
                <details style={{ marginTop: '0.5rem' }}>
                  <summary style={{ fontSize: '0.75rem', color: 'var(--rt-fg-2)', cursor: 'pointer' }}>
                    {extractionResult.matches.length} Trigger-Match{extractionResult.matches.length === 1 ? '' : 'es'} anzeigen
                  </summary>
                  <ul style={{ marginTop: '0.4rem', paddingLeft: '1rem', fontSize: '0.75rem', color: 'var(--rt-fg-1)' }}>
                    {matchedFromSignals(extractionResult.matches).map((uc, i) => (
                      <li key={uc.id} style={{ marginBottom: '0.3rem' }}>
                        <strong>{uc.title}</strong>{' '}
                        <span style={{ color: 'var(--rt-fg-2)', fontFamily: 'monospace', fontSize: '0.7rem' }}>
                          ({extractionResult.matches[i]?.confidence})
                        </span>
                        <div style={{ color: 'var(--rt-fg-2)', fontSize: '0.7rem', marginTop: '0.1rem' }}>
                          Trigger: {extractionResult.matches[i]?.matchedTriggers.join(', ')}
                        </div>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>

            <h2 style={{ fontSize: '1.1rem', fontWeight: 600, marginBottom: '0.5rem', lineHeight: 1.5 }}>
              In welchen Bereichen wird Ihr KI-System eingesetzt?
            </h2>
            <p style={{ color: 'var(--rt-fg-2)', fontSize: '0.875rem', marginBottom: '1.5rem' }}>
              Mehrfachauswahl möglich. Wir zeigen anschließend nur die für diese Bereiche relevanten Fragen.
              Querschnittsfragen (Chatbot, Deepfakes, Verbots-Praktiken) werden unabhängig davon abgefragt.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0.75rem', marginBottom: '1.5rem' }}>
              {REGISTRY.categories.map((cat) => {
                const selected = selectedCats.has(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    style={{
                      textAlign: 'left',
                      padding: '1rem',
                      border: `1px solid ${selected ? 'var(--rt-accent)' : 'var(--rt-line-strong)'}`,
                      borderRadius: 4,
                      background: selected ? 'rgba(59,130,246,0.08)' : 'transparent',
                      color: 'var(--rt-fg-0)',
                      cursor: 'pointer',
                      transition: 'border-color 0.15s, background 0.15s',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                      <div style={{ fontSize: '0.7rem', color: 'var(--rt-fg-2)', textTransform: 'uppercase', letterSpacing: '0.05em', fontFamily: 'monospace' }}>
                        {cat.annex_section}
                      </div>
                      <div style={{ width: 16, height: 16, border: `1px solid ${selected ? 'var(--rt-accent)' : 'var(--rt-line-strong)'}`, background: selected ? 'var(--rt-accent)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem' }}>
                        {selected ? '✓' : ''}
                      </div>
                    </div>
                    <div style={{ fontWeight: 600, fontSize: '0.95rem', marginBottom: '0.25rem' }}>{cat.label}</div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--rt-fg-2)', lineHeight: 1.4 }}>{cat.intro}</div>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ fontSize: '0.85rem', color: 'var(--rt-fg-2)' }}>
                {selectedCats.size === 0 ? (
                  <span>Keine Kategorie gewählt — nur Querschnittsfragen werden gestellt (3 Fragen).</span>
                ) : (
                  <span>
                    <strong style={{ color: 'var(--rt-fg-0)' }}>{filteredQuestions.length}</strong> Fragen ({selectedCats.size} {selectedCats.size === 1 ? 'Kategorie' : 'Kategorien'} + Querschnitt)
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={startQuestions}
                style={{
                  padding: '0.75rem 1.25rem',
                  border: '1px solid var(--rt-accent)',
                  background: 'var(--rt-accent)',
                  color: '#fff',
                  borderRadius: 4,
                  fontSize: '0.95rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Fragen starten →
              </button>
            </div>

            <div style={{ marginTop: '1.5rem', fontSize: '0.7rem', color: 'var(--rt-fg-3)', textAlign: 'center' }}>
              Annex-III-Registry v{REGISTRY.version} · {REGISTRY.use_cases.length} Use-Cases · {REGISTRY.categories.length} Kategorien
            </div>
          </div>
        </div>
      </div>
    );
  }

  // stage === 'questions'
  const q = filteredQuestions[step];
  if (!q) {
    // Edge-case: keine Fragen (sollte nicht passieren da Querschnitt immer 3 Q's hat)
    return (
      <div className="rs-tool" style={STYLE.page}>
        <div style={STYLE.container}>
          <Header />
          <div style={STYLE.card}>
            <p style={{ color: 'var(--rt-fg-2)' }}>Keine Fragen für die Auswahl. <button onClick={backToCategories} style={{ color: 'var(--rt-accent)', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>Zurück zur Kategorie-Auswahl</button></p>
          </div>
        </div>
      </div>
    );
  }
  const progress = Math.round((step / filteredQuestions.length) * 100);

  return (
    <div className="rs-tool" style={STYLE.page}>
      <div style={STYLE.container}>
        <Header />

        <div style={STYLE.card}>
          <div style={{ marginBottom: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'var(--rt-fg-3)', marginBottom: '0.4rem' }}>
              <span>
                <button
                  type="button"
                  onClick={backToCategories}
                  style={{ color: 'var(--rt-fg-2)', background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginRight: '0.5rem', fontSize: '0.75rem' }}
                  title="Zurück zur Kategorie-Auswahl"
                >
                  ← Kategorien
                </button>
                <span>· Frage {step + 1} von {filteredQuestions.length}</span>
              </span>
              <span>{progress}%</span>
            </div>
            <div style={{ height: 4, background: 'var(--rt-surface-2)', borderRadius: 2 }}>
              <div style={{ height: '100%', background: 'var(--rt-accent)', borderRadius: 2, width: progress + '%', transition: 'width 0.3s' }} />
            </div>
          </div>

          {q.transversal && (
            <div style={{ display: 'inline-block', fontSize: '0.65rem', padding: '0.15rem 0.5rem', border: '1px solid var(--rt-line-strong)', color: 'var(--rt-fg-2)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.75rem', fontFamily: 'monospace' }}>
              Querschnittsfrage
            </div>
          )}

          <h2 style={{ fontSize: '1.05rem', fontWeight: 600, marginBottom: '2rem', lineHeight: 1.55 }}>{q.text}</h2>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <button onClick={() => answer(q.id, true)} style={STYLE.btn}>✓ Ja</button>
            <button onClick={() => answer(q.id, false)} style={STYLE.btn}>✗ Nein</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Header() {
  return (
    <>
      <div style={{ fontSize: '0.7rem', color: 'var(--rt-fg-3)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '0.25rem' }}>
        EU AI Act · Annex III
      </div>
      <h1 style={{ fontSize: '2rem', fontWeight: 800, marginBottom: '0.25rem' }}>KI-Risikoklassifikation</h1>
      <p style={{ color: 'var(--rt-fg-2)', marginBottom: '1rem' }}>
        Registry-basierte Klassifikation gemäß Annex III der Verordnung 2024/1689 — deterministisch, juristisch granular.
      </p>
      <LegalDisclaimer context="classification" />
    </>
  );
}

function ResultPanel({ system, result, answeredCount }: {
  system: string;
  result: ClassificationResult;
  answeredCount: number;
}) {
  const isMinimal = result.severity === 'limited' && result.matchedUseCases.length === 0 && result.limitedTriggers.length === 0;
  const { activeTenantId } = useTenant();
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);

  async function saveToInventory() {
    if (!activeTenantId) return;
    const name = system.trim() || 'KI-System (ohne Namen)';
    const inventorySeverity: InventorySeverity = isMinimal
      ? 'minimal'
      : (result.severity as InventorySeverity);
    setSaveState('saving'); setSaveError(null);
    const r = await createRiskInventory({
      tenant_id: activeTenantId,
      name,
      severity: inventorySeverity,
      matched_use_cases: result.matchedUseCases.map((uc) => ({ id: uc.id, title: uc.title, category: uc.category })),
      prohibited_triggers: result.prohibitedTriggers,
      limited_triggers: result.limitedTriggers,
      has_prohibited_overlay: result.hasProhibitedOverlay,
      confidence_score: confidenceFor(result, answeredCount),
      registry_version: REGISTRY.version,
    });
    if (!r.ok) { setSaveState('error'); setSaveError(r.error?.message ?? 'Speichern fehlgeschlagen'); }
    else        setSaveState('saved');
  }

  const cfg = isMinimal ? {
    color: '#067647', bg: 'var(--rt-ok-bg)', border: 'var(--rt-ok-line)', label: 'MINIMALES RISIKO', icon: '✓',
    desc: 'Keine Annex-III-Use-Cases und keine Art.50-Transparenzpflichten getroffen. Empfehlung: Code-of-Conduct nach Art. 95 freiwillig adoptieren.',
  } : result.severity === 'prohibited' ? {
    color: '#b42318', bg: 'var(--rt-err-bg)', border: 'var(--rt-err-line)', label: 'VERBOTEN', icon: '🚫',
    desc: 'Mindestens ein Trigger fällt unter Art. 5 AI Act — vollständig verbotene Praktik. Einsatz in EU untersagt.',
  } : result.severity === 'high' ? {
    color: '#c4320a', bg: 'var(--rt-warn-bg)', border: 'var(--rt-warn-line)', label: 'HOHES RISIKO (Annex III)', icon: '⚠️',
    desc: `Ihr System ist nach Annex III als High-Risk eingestuft. ${result.matchedUseCases.length} Use-Case${result.matchedUseCases.length === 1 ? '' : 's'} matched. Conformity Assessment + Annex-IV-Dokumentation Pflicht vor Inverkehrbringen.`,
  } : {
    color: '#a15c07', bg: 'var(--rt-warn-bg)', border: 'var(--rt-warn-line)', label: 'BEGRENZTES RISIKO', icon: '⚡',
    desc: 'Ihr System unterliegt Transparenzpflichten nach Art. 50 — User müssen wissen dass sie mit KI interagieren bzw. Output ist als KI-generiert zu markieren.',
  };

  const obligations = aggregateObligations(result.matchedUseCases.map((uc) => uc.id));
  const confidence = confidenceFor(result, answeredCount);

  return (
    <div>
      {/* Severity-Card */}
      <div style={{ background: cfg.bg, border: `1px solid ${cfg.border}`, borderRadius: 4, padding: '1.5rem', marginBottom: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
          <span style={{ fontSize: '1.5rem' }}>{cfg.icon}</span>
          <div style={{ color: cfg.color, fontWeight: 800, fontSize: '1.15rem', letterSpacing: '0.04em' }}>{cfg.label}</div>
        </div>
        {system && <div style={{ fontSize: '0.85rem', color: 'var(--rt-fg-1)', marginBottom: '0.4rem' }}>System: <strong>{system}</strong></div>}
        <p style={{ color: 'var(--rt-fg-0)', lineHeight: 1.6, marginBottom: 0 }}>{cfg.desc}</p>
        <div style={{ marginTop: '1rem' }}>
          <ConfidenceScore score={confidence} flags={[]} />
        </div>
        <div style={{ marginTop: '1rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => downloadMarkdown({
              system,
              severity: result.severity,
              isMinimal,
              matchedUseCases: result.matchedUseCases,
              prohibitedTriggers: result.prohibitedTriggers,
              limitedTriggers: result.limitedTriggers,
              obligations,
              confidence,
            })}
            style={{
              padding: '0.5rem 0.9rem',
              background: 'var(--rt-accent)',
              border: '1px solid var(--rt-accent)',
              color: '#fff',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              borderRadius: 2,
            }}
          >
            ⤓ Klassifikations-Doku als Markdown
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            style={{
              padding: '0.5rem 0.9rem',
              background: 'transparent',
              border: '1px solid var(--rt-line-strong)',
              color: 'var(--rt-fg-1)',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              borderRadius: 2,
            }}
          >
            ⎙ Drucken / als PDF speichern
          </button>
          {activeTenantId && (
            <button
              type="button"
              onClick={() => void saveToInventory()}
              disabled={saveState === 'saving' || saveState === 'saved'}
              style={{
                padding: '0.5rem 0.9rem',
                background: saveState === 'saved' ? '#166534' : 'transparent',
                border: '1px solid ' + (saveState === 'saved' ? 'var(--rt-ok-line)' : 'var(--rt-line-strong)'),
                color: saveState === 'saved' ? 'var(--rt-ok-fg)' : 'var(--rt-fg-1)',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: saveState === 'saving' || saveState === 'saved' ? 'default' : 'pointer',
                borderRadius: 2,
              }}
              title="In das KI-Risiko-Inventar Ihres Tenants speichern"
            >
              {saveState === 'saving' ? '⏳ Speichere…'
                : saveState === 'saved' ? '✓ Im Inventar gespeichert'
                : '💾 In Tenant-Inventar speichern'}
            </button>
          )}
        </div>
        {saveError && (
          <div style={{ marginTop: '0.5rem', padding: '0.4rem 0.6rem', background: 'var(--rt-err-bg)', border: '1px solid var(--rt-err-line)', borderRadius: 2, fontSize: '0.75rem', color: 'var(--rt-err-fg)' }}>
            {saveError}
          </div>
        )}
      </div>

      {/* Prohibited Triggers */}
      {result.prohibitedTriggers.length > 0 && (
        <Section title="Verbotene Praktiken (Art. 5 AI Act)">
          {result.prohibitedTriggers.map((t, i) => (
            <div key={i} style={{ padding: '1rem', border: '1px solid var(--rt-err-line)', borderRadius: 4, marginBottom: '0.5rem', background: 'var(--rt-err-bg)' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--rt-err-fg)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.3rem' }}>{t.norm}</div>
              <div style={{ color: 'var(--rt-err-fg)' }}>{t.rationale}</div>
            </div>
          ))}
        </Section>
      )}

      {/* Annex-III Prohibited-Overlay-Hinweis */}
      {result.hasProhibitedOverlay && result.matchedUseCases.length > 0 && (
        <div style={{ padding: '1rem', border: '1px solid #ea580c', background: 'var(--rt-warn-bg)', borderRadius: 4, marginBottom: '1.5rem' }}>
          <div style={{ color: 'var(--rt-warn-fg)', fontSize: '0.85rem' }}>
            ⚠ Mindestens ein matched Use-Case hat einen <strong>Art. 5-Verbots-Overlay</strong> (z.B. Emotion-Recognition am Arbeitsplatz). Prüfen Sie die Detail-Cards unten ob Ihr Kontext unter die Verbots-Variante fällt.
          </div>
        </div>
      )}

      {/* Matched Use-Cases */}
      {result.matchedUseCases.length > 0 && (
        <Section title={`Annex-III Use-Cases (${result.matchedUseCases.length})`}>
          {result.matchedUseCases.map((uc) => {
            const cat = getCategory(uc.category);
            return (
              <div key={uc.id} style={{ padding: '1.25rem', border: '1px solid var(--rt-line-strong)', borderRadius: 4, marginBottom: '0.75rem', background: 'var(--rt-surface)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--rt-fg-2)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.4rem' }}>
                  {cat?.annex_section} · {cat?.label}
                </div>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--rt-fg-0)', marginBottom: '0.5rem' }}>{uc.title}</h3>
                <p style={{ color: 'var(--rt-fg-1)', lineHeight: 1.55, marginBottom: '0.75rem' }}>{uc.description}</p>

                {uc.examples_de && uc.examples_de.length > 0 && (
                  <div style={{ marginBottom: '0.75rem' }}>
                    <div style={{ fontSize: '0.7rem', color: 'var(--rt-fg-2)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>Beispiele</div>
                    <ul style={{ margin: 0, paddingLeft: '1.25rem', color: 'var(--rt-fg-1)', fontSize: '0.85rem' }}>
                      {uc.examples_de.map((ex) => <li key={ex}>{ex}</li>)}
                    </ul>
                  </div>
                )}

                {uc.prohibited_overlay && (
                  <div style={{ padding: '0.6rem 0.8rem', border: '1px solid #ea580c', borderRadius: 4, fontSize: '0.8rem', color: 'var(--rt-warn-fg)', marginBottom: '0.5rem' }}>
                    <strong>Art.5-Overlay:</strong> {uc.prohibited_overlay}
                  </div>
                )}
                {uc.carve_out && (
                  <div style={{ padding: '0.6rem 0.8rem', border: '1px solid #16a34a', borderRadius: 4, fontSize: '0.8rem', color: 'var(--rt-ok-fg)', marginBottom: '0.5rem' }}>
                    <strong>Ausnahme:</strong> {uc.carve_out}
                  </div>
                )}

                <div style={{ marginTop: '0.75rem' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--rt-fg-2)', textTransform: 'uppercase', marginBottom: '0.3rem' }}>Normen-Referenzen</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                    {uc.norms.map((n) => (
                      <span key={n} style={{ fontSize: '0.7rem', padding: '0.15rem 0.5rem', border: '1px solid var(--rt-line-strong)', borderRadius: 2, color: 'var(--rt-fg-1)', fontFamily: 'monospace' }}>
                        {n}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </Section>
      )}

      {/* Aggregated Obligations als 4-Phasen-Roadmap */}
      {obligations.length > 0 && (
        <Section title={`Compliance-Roadmap (${obligations.length} Pflichten · ${[...obligationsByPhase(obligations).keys()].length} Phasen)`}>
          {[...obligationsByPhase(obligations).entries()].map(([phase, items]) => {
            const phaseMeta = getPhase(phase);
            return (
              <div key={phase} style={{ marginBottom: '1rem', padding: '1rem', border: '1px solid var(--rt-line-strong)', borderLeftWidth: 3, borderLeftColor: phaseColor(phase), background: 'var(--rt-surface)' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginBottom: '0.5rem' }}>
                  <span style={{ fontFamily: 'monospace', fontSize: '0.7rem', color: phaseColor(phase), fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Phase {phase}
                  </span>
                  <span style={{ fontWeight: 700, color: 'var(--rt-fg-0)', fontSize: '0.95rem' }}>{phaseMeta?.label ?? `Phase ${phase}`}</span>
                </div>
                {phaseMeta && (
                  <p style={{ fontSize: '0.8rem', color: 'var(--rt-fg-2)', marginBottom: '0.75rem', lineHeight: 1.5 }}>{phaseMeta.description}</p>
                )}
                <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
                  {items.map(({ key, meta }) => (
                    <li key={key} style={{ padding: '0.6rem 0', borderTop: '1px solid var(--rt-line)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem', marginBottom: '0.2rem' }}>
                        <span style={{ fontWeight: 600, color: 'var(--rt-fg-0)', fontSize: '0.875rem' }}>{meta.label}</span>
                        <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'baseline', flexShrink: 0 }}>
                          <EffortBadge effort={meta.effort} />
                          <span style={{ fontSize: '0.7rem', color: 'var(--rt-fg-2)', fontFamily: 'monospace' }}>~{meta.estimated_days}d</span>
                        </div>
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--rt-fg-1)', lineHeight: 1.5, marginBottom: '0.25rem' }}>{meta.description}</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--rt-fg-3)', fontFamily: 'monospace' }}>{meta.ai_act_article}</div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </Section>
      )}

      {/* Limited-Risk Triggers */}
      {result.limitedTriggers.length > 0 && (
        <Section title="Transparenz-Pflichten (Art. 50)">
          {result.limitedTriggers.map((t, i) => (
            <div key={i} style={{ padding: '1rem', border: '1px solid var(--rt-warn-line)', borderRadius: 4, marginBottom: '0.5rem', background: 'var(--rt-warn-bg)' }}>
              <div style={{ fontSize: '0.7rem', color: 'var(--rt-warn-fg)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.3rem' }}>{t.norm}</div>
              <div style={{ color: 'var(--rt-warn-fg)' }}>{t.rationale}</div>
            </div>
          ))}
        </Section>
      )}

    </div>
  );
}

function phaseColor(phase: number): string {
  const map: Record<number, string> = {
    1: '#3b82f6', // blue — Doku
    2: '#a855f7', // purple — Human-in-Loop
    3: '#10b981', // emerald — Logging
    4: '#f59e0b', // amber — Governance
  };
  return map[phase] ?? '#6b7280';
}

function EffortBadge({ effort }: { effort: Effort }) {
  const cfg = effort === 'high' ? { label: 'Hoch', color: 'var(--rt-err-fg)', bg: 'var(--rt-err-bg)' }
    : effort === 'medium' ? { label: 'Mittel', color: 'var(--rt-warn-fg)', bg: 'var(--rt-warn-bg)' }
    : { label: 'Niedrig', color: 'var(--rt-ok-fg)', bg: 'var(--rt-ok-bg)' };
  return (
    <span style={{ fontSize: '0.65rem', fontFamily: 'monospace', textTransform: 'uppercase', letterSpacing: '0.05em', padding: '0.1rem 0.4rem', border: `1px solid ${cfg.bg}`, color: cfg.color, background: 'transparent', borderRadius: 2 }}>
      {cfg.label}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: '1.5rem' }}>
      <div style={{ fontSize: '0.7rem', color: 'var(--rt-fg-2)', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '0.6rem', fontWeight: 600 }}>
        {title}
      </div>
      {children}
    </div>
  );
}
