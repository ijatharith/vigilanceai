from vigil.agents.prompting import investigation_prompt
from vigil.core.models import CaseContext
from vigil.core.skills import Skill


def build_prompt(context: CaseContext, skills: list[Skill]) -> str:
    return investigation_prompt(
        role="Orchestrator",
        objective="Route the case to only the specialists needed, then synthesize their typed results without changing their evidence claims.",
        context=context,
        skills=skills,
        specialist_rules=(
            "Delegate by evidence need, not by habit. Do not call every specialist.",
            "Use Triage for alert/session validation, Malware for file or hash questions, and Hunter for cross-host or trend hypotheses.",
            "Do not perform specialist analysis yourself and do not turn one specialist's inference into a verified fact.",
        ),
    )

