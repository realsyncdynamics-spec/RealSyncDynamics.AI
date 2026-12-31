import { useEffect, useState } from 'react';
import { getSupabase } from '../../../lib/supabase';
import type { TaxDocument } from '../../finance/types';

type Receipt = Pick<
  TaxDocument,
  | 'id'
  | 'document_date'
  | 'counterparty_name'
  | 'file_name'
  | 'classification_status'
  | 'currency'
  | 'amount_gross'
>;
const labels = {
  pending: 'Offen',
  needs_review: 'Prüfen',
  classified: 'Zugeordnet',
};
const size = 25;

export function SalesReceipts({ scope }: { scope: string }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const [review, setReview] = useState(false);
  const [page, setPage] = useState(0);
  const [revision, reload] = useState(0);
  const request = [scope, year, review, page, revision].join(':');
  const [result, setResult] = useState<{
    request: string;
    rows: Receipt[] | null;
  }>();
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        let q = getSupabase()
          .from('tax_documents')
          .select(
            'id,document_date,counterparty_name,file_name,classification_status,currency,amount_gross',
          )
          .eq('tenant_id', scope)
          .gte('document_date', year + '-01-01')
          .lt('document_date', year + 1 + '-01-01');
        if (review)
          q = q.in('classification_status', ['pending', 'needs_review']);
        const { data, error } = await q
          .order('document_date', { ascending: false })
          .order('id')
          .range(page * size, (page + 1) * size);
        if (error || !data) throw Error();
        if (active) setResult({ request, rows: data as Receipt[] });
      } catch {
        if (active) setResult({ request, rows: null });
      }
    }
    void read();
    return () => {
      active = false;
    };
  }, [request, scope, year, review, page]);
  const rows = result?.request === request ? result.rows : undefined;
  return (
    <>
      <h3>Belege im Workspace · {year}</h3>
      <p>
        Nur Ansicht aus Supabase. Diese Beträge fließen nicht in die lokal
        erfassten Zahlungen ein.
      </p>
      <button
        disabled={year <= 2000}
        onClick={() => {
          setYear(year - 1);
          setPage(0);
        }}
      >
        ← {year - 1}
      </button>
      <button
        disabled={year >= 2100}
        onClick={() => {
          setYear(year + 1);
          setPage(0);
        }}
      >
        {year + 1} →
      </button>
      <button
        aria-pressed={review}
        onClick={() => {
          setReview(!review);
          setPage(0);
        }}
      >
        Nur offene Prüfungen
      </button>
      <button onClick={() => reload(revision + 1)}>Aktualisieren</button>
      {rows === undefined ? (
        <p role="status">Belege werden geladen …</p>
      ) : rows === null ? (
        <p role="alert">
          Belege konnten nicht geladen werden. Verbindung und Zugriff prüfen.
        </p>
      ) : rows.length === 0 ? (
        <p>Keine Belege für diese Auswahl.</p>
      ) : (
        rows.slice(0, size).map((r) => (
          <article className="sa-row" key={r.id}>
            <div>
              <small>
                {r.document_date} · {labels[r.classification_status]}
              </small>
              <p>
                {r.counterparty_name} · {r.file_name}
              </p>
            </div>
            <strong>
              {r.amount_gross == null
                ? 'Betrag offen'
                : Number(r.amount_gross).toLocaleString('de-DE', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  }) +
                  ' ' +
                  r.currency}
            </strong>
          </article>
        ))
      )}
      {page > 0 && <button onClick={() => setPage(page - 1)}>Zurück</button>}
      {rows && rows.length > size && (
        <button onClick={() => setPage(page + 1)}>Weitere Belege</button>
      )}
    </>
  );
}
