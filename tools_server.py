"""Read-only MCP tools. The caller sets a fixed role for each server instance."""
import asyncio
from datetime import timedelta
from typing import Any, Literal

from mcp.server.fastmcp import FastMCP
from mcp.shared.memory import create_connected_server_and_client_session

import analytics
import kb


def create_server(role: Literal["operator", "supervisor"] = "operator") -> FastMCP:
    server = FastMCP("CivicLens", log_level="WARNING")

    @server.tool()
    def query_tickets(topic: str = "", street: str = "", days: int = 7) -> dict[str, Any]:
        """按主题、街道及回溯天数，比较连续两期受理情况。仅访问合成数据。"""
        return analytics.stats(topic, street, days)

    @server.tool()
    def search_guides(query: str, topic: str = "") -> dict[str, Any]:
        """仅在当前演示身份的有效指引中寻找相关片段。"""
        return {"hits": kb.search(query, role, topic, limit=3)}

    return server


_SERVERS = {role: create_server(role) for role in ("operator", "supervisor")}


async def _request(role: str, name: str, args: dict):
    async with create_connected_server_and_client_session(
        _SERVERS[role], read_timeout_seconds=timedelta(seconds=12)
    ) as session:
        result = await session.call_tool(name, args)
    if result.isError or result.structuredContent is None:
        raise RuntimeError(f"{name} 未返回结构化结果")
    return result.structuredContent


def call(role: str, name: str, **args) -> dict:
    # The synchronous graph runs in a worker thread. No extra socket or process.
    return asyncio.run(_request(role, name, args))


if __name__ == "__main__":
    _SERVERS["operator"].run(transport="stdio")
