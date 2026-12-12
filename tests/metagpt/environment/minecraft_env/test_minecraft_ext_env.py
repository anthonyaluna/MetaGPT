#!/usr/bin/env python
# -*- coding: utf-8 -*-
# @Desc   : the unittest of MinecraftExtEnv


import os
from io import StringIO
from unittest.mock import Mock

from metagpt.environment.base_env import Environment
from metagpt.environment.minecraft import minecraft_ext_env, process_monitor
from metagpt.environment.minecraft.minecraft_ext_env import (
    MINEFLAYER_AUTH_TOKEN_ENV,
    MinecraftExtEnv,
)


class _Bridge(MinecraftExtEnv, Environment):
    """Use MinecraftEnv's concrete bases without requiring the game or vector stores."""


def test_minecraft_ext_env(tmp_path, monkeypatch):
    monkeypatch.setattr(minecraft_ext_env, "MC_CKPT_DIR", tmp_path)
    ext_env = _Bridge.model_validate({})
    assert isinstance(ext_env, _Bridge)
    assert ext_env.server == f"{ext_env.server_host}:{ext_env.server_port}"
    assert tmp_path.joinpath("skill/code").exists()
    assert ext_env.warm_up.get("optional_inventory_items") == 7


def test_bridge_authentication_across_restarts(tmp_path, monkeypatch):
    monkeypatch.setattr(minecraft_ext_env, "MC_CKPT_DIR", tmp_path)
    monkeypatch.delenv(MINEFLAYER_AUTH_TOKEN_ENV, raising=False)
    bridge = _Bridge(server_port="3000", has_reset=True, reset_options={"port": 25565})
    post = Mock()
    post.return_value.status_code = 200
    post.return_value.json.return_value = "{}"
    monkeypatch.setattr(minecraft_ext_env.requests, "post", post)
    launch = Mock()
    monkeypatch.setattr(process_monitor.psutil, "Popen", launch)

    previous = None
    for _ in range(2):
        process = Mock(stdout=StringIO("Server started on port 3000\n"))
        process.is_running.return_value = True
        launch.return_value = process
        bridge.check_process()
        bridge.connected = True
        assert bridge._step("example", "helpers") == {}
        assert bridge.close()
        bridge.mineflayer.thread.join(timeout=2)
        assert not bridge.mineflayer.thread.is_alive()
        process.is_running.return_value = False

        token = launch.call_args.kwargs["env"][MINEFLAYER_AUTH_TOKEN_ENV]
        assert token and token != previous
        assert token not in str(launch.call_args.args)
        assert MINEFLAYER_AUTH_TOKEN_ENV not in os.environ
        assert "mineflayer_auth_token" not in bridge.model_dump()
        calls = post.call_args_list
        routes = ["start", "step", "pause", "pause", "stop"]
        assert [call.args[0] for call in calls] == [f"{bridge.server}/{route}" for route in routes]
        assert all(call.kwargs["headers"]["Authorization"] == f"Bearer {token}" for call in calls)
        assert calls[0].kwargs["json"] == bridge.reset_options
        assert calls[1].kwargs["json"] == {"code": "example", "programs": "helpers"}
        previous = token
        post.reset_mock()
