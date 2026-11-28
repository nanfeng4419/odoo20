# -*- coding: utf-8 -*-
"""Message / tool types shared by the provider layer and the agent loop.

The shapes mirror the enterprise AI protocol so that the agent loop, the
front-end and the tool layer all speak the same language:

``messages``
    A list of ``{'role': 'user'|'assistant', 'content': [part, ...]}``.

``part``
    ``{'type': 'text', 'text': str}``
    ``{'type': 'inline_data', 'mimetype': str, 'data': str}``
    ``{'type': 'tool_call', 'name': str, 'args': dict, 'call_id': str}``
    ``{'type': 'tool_result', 'tool_name': str, 'tool_call_id': str,
       'result': [part, ...], 'success': bool}``
"""
from typing import Any, Literal, NotRequired, TypedDict


class TextPart(TypedDict):
    type: Literal['text']
    text: str
    metadata: NotRequired[dict[str, Any]]


class InlineDataPart(TypedDict):
    type: Literal['inline_data']
    data: Any
    mimetype: str
    metadata: NotRequired[dict[str, Any]]


AIMessageParts = list  # list[TextPart | InlineDataPart]


class ToolCallPart(TypedDict):
    type: Literal['tool_call']
    name: str
    args: Any
    call_id: str


class ToolResultPart(TypedDict):
    type: Literal['tool_result']
    tool_name: str
    tool_call_id: str
    result: AIMessageParts
    success: bool


class UserMessage(TypedDict):
    role: Literal['user']
    content: list


class AssistantMessage(TypedDict):
    role: Literal['assistant']
    content: list


Message = dict


class Tool(TypedDict):
    """A tool as advertised to the model."""
    name: str
    instructions: str
    schema: dict[str, Any] | None


class CompletionSuccess(TypedDict):
    kind: Literal['success']
    message: AssistantMessage


class CompletionFailure(TypedDict):
    kind: Literal['failure']
    code: str
    detail: NotRequired[str]


CompletionResult = dict
