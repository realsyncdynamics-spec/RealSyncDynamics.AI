-- Rueckfall S2 (20261206120000_runtime_approval_gates_no_self_approval.sql)
-- Nur verwenden, wenn die Forward-Migration angewendet wurde und mit
-- Owner-Einzel-Freigabe. Stellt den unsicheren Vorzustand wieder her
-- (jedes Mitglied darf Gates per UPDATE entscheiden)!
--
-- Bleibt bewusst stehen: Spalte `requested_by` und Prueftabelle
-- `runtime_approval_gate_decisions` (kein Nachweisverlust, keine Datenloeschung).

BEGIN;

GRANT UPDATE ON public.runtime_approval_gates TO authenticated;

DROP POLICY IF EXISTS runtime_approval_gates_tenant_update ON public.runtime_approval_gates;
CREATE POLICY runtime_approval_gates_tenant_update
  ON public.runtime_approval_gates FOR UPDATE
  USING (EXISTS (
    SELECT 1 FROM public.runtime_executions e
     WHERE e.id = runtime_approval_gates.execution_id
       AND public.is_tenant_member(e.tenant_id)
  ));

DROP FUNCTION IF EXISTS public.decide_approval_gate(uuid, text, text);

DROP TRIGGER IF EXISTS runtime_approval_gates_before_insert ON public.runtime_approval_gates;
DROP FUNCTION IF EXISTS public.runtime_approval_gates_before_insert();

COMMIT;
