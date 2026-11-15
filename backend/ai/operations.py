from dataclasses import dataclass
from typing import Dict, Optional


@dataclass
class OperationDefinition:
    id: str
    template_name: str
    default_temperature: float
    description: str


OPERATIONS: Dict[str, OperationDefinition] = {
    "rewrite": OperationDefinition(
        "rewrite", "rewrite", 0.7, "General prose polish"
    ),
    "grammar": OperationDefinition(
        "grammar", "grammar", 0.2, "Fix grammar and typos"
    ),
    "improve_description": OperationDefinition(
        "improve_description",
        "improve_description",
        0.7,
        "Enrich sensory details",
    ),
    "expand": OperationDefinition(
        "expand", "expand", 0.8, "Flesh out scenes and interiority"
    ),
    "condense": OperationDefinition(
        "condense", "condense", 0.5, "Tighten sentences and cut fluff"
    ),
}


def get_operation(operation_id: str) -> Optional[OperationDefinition]:
    """Retrieves an operation definition by its ID."""
    return OPERATIONS.get(operation_id)
