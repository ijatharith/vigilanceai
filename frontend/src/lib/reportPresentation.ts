import type { CaseReport, CaseRow, Hypothesis, ObservedFact } from "./types";

export interface ReportSummaryPresentation {
  whatHappened: string;
  whyItMatters: string;
  assessmentLabel: string;
  evidenceFound: {
    facts: ObservedFact[];
    hypotheses: (Hypothesis & { agentId: string })[];
  };
  recommendedNextSteps: string[];
  uncertaintyAndLimitations: string[];
}

const ASSESSMENT_EXPLANATIONS: Record<CaseReport["security_assessment"], { label: string; meaning: string }> = {
  suspicious: {
    label: "Suspicious",
    meaning:
      "The investigation found indicators that warrant analyst attention. This is not confirmed proof of compromise until reviewed by a human analyst.",
  },
  benign: {
    label: "Benign",
    meaning:
      "Available evidence suggests routine or expected activity, though analysts should verify context before resolving.",
  },
  inconclusive: {
    label: "Inconclusive",
    meaning:
      "Available telemetry was insufficient to classify the activity reliably as malicious or benign.",
  },
  unknown: {
    label: "Unknown",
    meaning:
      "The system could not establish the nature of the activity from current evidence.",
  },
};

export function buildReportSummary(report: CaseReport, caseRow?: Pick<CaseRow, "disposition"> | null): ReportSummaryPresentation {
  const whatHappened =
    report.executive_summary.trim() || "No investigation summary is available for this case.";

  const assessmentInfo =
    ASSESSMENT_EXPLANATIONS[report.security_assessment] ?? ASSESSMENT_EXPLANATIONS.unknown;

  const statusNote =
    report.status === "partial"
      ? " Execution finished partially, so some checks or specialist steps did not complete."
      : report.status === "failed"
        ? " The investigation failed to complete all planned steps."
        : "";

  const dispositionNote = caseRow?.disposition
    ? ` Human analyst disposition is recorded separately (${caseRow.disposition.replace(/_/g, " ")}).`
    : " Analyst review and final disposition remain separate from this AI assessment.";

  const whyItMatters = `${assessmentInfo.meaning}${statusNote}${dispositionNote}`;

  const hypotheses: (Hypothesis & { agentId: string })[] = [];
  const uncertaintySet = new Set<string>();

  if (report.status === "partial") {
    uncertaintySet.add("Investigation status is partial; treat findings as incomplete.");
  }
  if (report.security_assessment === "inconclusive" || report.security_assessment === "unknown") {
    uncertaintySet.add(
      `Security assessment is ${report.security_assessment}; available evidence did not settle intent.`,
    );
  }

  for (const q of report.unresolved_questions ?? []) {
    const trimmed = q.trim();
    if (trimmed) uncertaintySet.add(trimmed);
  }

  for (const sp of report.specialist_results ?? []) {
    for (const h of sp.hypotheses ?? []) {
      hypotheses.push({ ...h, agentId: sp.agent_id });
    }
    for (const gap of sp.evidence_gaps ?? []) {
      const trimmed = gap.trim();
      if (trimmed) uncertaintySet.add(trimmed);
    }
    for (const lim of sp.limitations ?? []) {
      const trimmed = lim.trim();
      if (trimmed) uncertaintySet.add(trimmed);
    }
  }

  if (uncertaintySet.size === 0) {
    uncertaintySet.add(
      "AI-generated summaries and reference checks do not replace human verification of raw logs.",
    );
  }

  return {
    whatHappened,
    whyItMatters,
    assessmentLabel: assessmentInfo.label,
    evidenceFound: {
      facts: report.supported_findings ?? [],
      hypotheses,
    },
    recommendedNextSteps: (report.next_steps ?? []).filter((s) => s.trim().length > 0),
    uncertaintyAndLimitations: [...uncertaintySet],
  };
}
