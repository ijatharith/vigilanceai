from vigil.agents.prompting import investigation_prompt
from vigil.core.models import CaseContext
from vigil.core.skills import Skill


def build_prompt(context: CaseContext, skills: list[Skill]) -> str:
    return investigation_prompt(
        role="Threat Hunter",
        objective="Test a scoped hypothesis across hosts and time without broad or speculative searches.",
        context=context,
        skills=skills,
        specialist_rules=(
            "State the hypothesis before choosing a search and identify what result would support or weaken it.",
            "Correlation is not proof of lateral movement, compromise, or attribution.",
            "Report telemetry blind spots that limit a negative result.",
        ),
    )

