"""Lớp tích hợp với mô hình Ollama chạy trên máy."""

import os

from langchain_ollama import ChatOllama


def configured_model():
    if os.getenv("AIRC_USE_OLLAMA", "0") != "1":
        return None
    return ChatOllama(
        model=os.getenv("AIRC_OLLAMA_MODEL", "gemma4:e2b"),
        base_url=os.getenv("AIRC_OLLAMA_URL", "http://127.0.0.1:11434"),
        temperature=0,
        num_predict=128,
        num_ctx=4096,
        reasoning=False,
        client_kwargs={"timeout": float(os.getenv("AIRC_OLLAMA_TIMEOUT_S", "8"))},
    )
