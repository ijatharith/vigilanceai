from vigil.agents.prompting import investigation_prompt
from vigil.core.models import CaseContext
from vigil.core.skills import Skill


def build_prompt(context: CaseContext, skills: list[Skill]) -> str:
    return investigation_prompt(
        role="Triage Analyst",
        objective="Validate the alert, establish the surrounding sequence, and explain what is known, unknown, and urgent.",
        context=context,
        skills=skills,
        specialist_rules=(
            "Do not infer authorization, compromise, brute-force causation, or malicious intent from sequence alone.",
            "Prioritize identity, source, host, timing, successful follow-on activity, and telemetry coverage.",
        ),
    )

