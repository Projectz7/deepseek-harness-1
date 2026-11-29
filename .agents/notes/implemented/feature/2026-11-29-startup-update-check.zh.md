# Agent Note: Startup update check

Status: implemented

[English](2026-11-29-startup-update-check.md) | 中文

## 问题

harness 本地比跟踪分支多 45 个提交，又比仓库主线少 1079 个提交，但启动时没有任何提示。发现这件事需要手动执行 `git fetch` 和 `git rev-list`，因此部署可能长期停留在旧版本。自动合并不可接受：主线重构了包结构，直接 merge 会产生 108 个冲突和一个无法安装的工作区。

## 决定

`scripts/check-updates.mjs` 通过 `abrir-hermes.bat` 在每次启动时运行。它有超时地 fetch，比较当前分支与上游以及仓库默认分支，并输出简短的葡语报告：上游新提交、尚未推送的本地提交、主线分岔警告。它从不修改文件。可选的 `--apply` 只在没有本地提交且工作区干净时执行 fast-forward；分岔的分支始终需要人在 merge 与 rebase 之间决定。网络失败只是提示，不阻断启动。

## 后果

fetch 有上限且失败不致命，启动仍然很快。报告区分「落后」与「分岔」，不会把安全的 fast-forward 与迁移混为一谈。检查位于 Windows 启动脚本而非 Cordis boot 中，因此绕过该脚本的启动方式不会看到报告。

## 备选方案

- 在 Cordis boot 期间用插件检查：被否决，因为它给每个宿主（包括测试）增加网络延迟和服务所有者。
- 自动 pull 或 rebase：被否决，因为主线历史重写可能悄悄丢弃本地工作或产生冲突。
- 完全不检查：被否决，因为陈旧部署对所有者不可见。

## 测试

`node --check scripts/check-updates.mjs` 通过；脚本已在真实仓库运行，正确报告了 45 个本地提交和 1079 个主线分岔提交。
