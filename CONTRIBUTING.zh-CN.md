# 为 Documenso 做贡献

> [English](./CONTRIBUTING.md) | 简体中文

> **我们已不再接受外部拉取请求（PR）。**
>
> 除了一小部分我们直接联系的受信任贡献者之外，我们不再合并外部 PR。新的拉取请求通常会被关闭，并附上改为提交 issue 的建议。这是出于安全考虑的决定，并非对你工作的评判。完整原因请阅读[为什么我们暂停接受外部拉取请求](https://documenso.com/blog/why-we-re-pausing-external-pull-requests)。
>
> Documenso 依然保持开源。你仍然可以阅读、审计、运行和 fork 代码。最好的贡献方式是提交详细的 issue。

## 现在如何做贡献

最有用的贡献是提交一份详细的 issue。请把它当作一份规格说明，细节越丰富越好：

- 你试图解决的问题，以及它影响到了谁
- 你期望该功能或改动如何表现
- 边界情况、约束条件，以及你已经考虑过的任何内容
- 在有助于说明时，附上示例、原型图或参考资料

在提交 issue 之前，请先在[现有 issue](https://github.com/documenso/documenso/issues)和[讨论区](https://github.com/documenso/documenso/discussions)中搜索相关条目。如果提案足够详细且符合 Documenso 的发展方向，我们会接手并据此实现。

对于安全漏洞，请勿公开提交 issue，而应遵循我们的[安全政策](./SECURITY.md)。

---

以下章节面向与我们直接合作的受信任贡献者，以及任何在本地运行 Documenso 或维护 fork 的人。

## PR 和 Issue 仅限使用英文

请使用英文撰写所有 issue、拉取请求及相关评论，以便维护者和更广泛的贡献者社区能够跟进讨论。

## 领取 issue

在领取 issue 之前，请确保：

- 该 issue 已被添加公开标签
- 该 issue 定义清晰且已被理解
- 尚无人被指派到该 issue
- 尚无人表示有意处理该 issue

然后你可以：

1. 在 issue 下评论，说明你打算处理它
2. 开始处理该 issue

随时欢迎你在 issue 中提问或寻求澄清。

## 开发

开发分支为 <code>main</code>。所有拉取请求都应针对该分支提交。如果你在入门时需要帮助，请[加入我们的 Discord](https://documen.so/discord)。

1. [Fork](https://help.github.com/articles/fork-a-repo/) 本仓库到你自己的 GitHub 账号，然后将其[克隆](https://help.github.com/articles/cloning-a-repository/)到本地设备。
2. 创建一个新分支：

- 创建一个新分支（包含 issue id 和一段可读的描述）：

  ```sh
  git checkout -b feat/doc-999-somefeature-that-rocks
  ```

3. 更多设置细节请参阅[开发者设置](https://github.com/documenso/documenso/blob/main/README.md#developer-setup)。

## 构建

> **注意**
> 在推送代码或创建 PR 之前，请确保你能够完成完整的生产构建。

你可以使用以下命令构建项目：

```bash
npm run build
```

## 使用 OpenCode 进行 AI 辅助开发

我们使用 [OpenCode](https://opencode.ai) 进行 AI 辅助开发。OpenCode 提供自定义命令和技能，以帮助保持一致性和简化常见工作流程。

OpenCode 可与大多数主流 AI 提供商（Anthropic、OpenAI、Google 等）配合使用，你也可以使用 [Zen](https://opencode.ai/zen) 获得优化的编码模型。请在 OpenCode 设置中配置你偏好的提供商。

> **重要**：所有 AI 生成的代码在提交 PR 之前必须由贡献者彻底审查。你有责任理解并验证你提交的每一行代码。如果我们发现贡献者只是把 AI 生成的代码直接丢过来而没有进行适当的审查，他们将被禁止参与该仓库。

### 入门

1. 安装 OpenCode（其他安装方式请参阅 [opencode.ai](https://opencode.ai)）：
   ```bash
   curl -fsSL https://opencode.ai/install | bash
   ```
2. 配置你的 AI 提供商（或使用 Zen 获取优化的模型）
3. 在项目根目录运行 `opencode`

### 可用命令

在 OpenCode 中输入命令名称即可使用这些命令：

| 命令                           | 描述                                            |
| ------------------------------ | ----------------------------------------------- |
| `/implement <spec-path>`       | 自动实现 `.agents/plans/` 中的规格说明          |
| `/continue <spec-path>`        | 继续上一次会话中的规格说明实现                  |
| `/interview <file-path>`       | 深入访谈以完善规格说明或设计                    |
| `/document <module-path>`      | 为模块或功能生成 MDX 文档                       |
| `/commit`                      | 为已暂存的改动创建符合约定的提交                |
| `/create-plan <slug>`          | 在 `.agents/plans/` 中创建新的计划文件          |
| `/create-scratch <slug>`       | 在 `.agents/scratches/` 中创建笔记草稿文件      |
| `/create-justification <slug>` | 在 `.agents/justifications/` 中创建理由说明文件 |

### 典型工作流程

1. **创建计划**：使用 `/create-plan my-feature` 为新功能起草规格说明
2. **完善规格**：使用 `/interview .agents/plans/<file>.md` 细化需求
3. **实现**：使用 `/implement .agents/plans/<file>.md` 构建该功能
4. **必要时继续**：使用 `/continue .agents/plans/<file>.md` 从上次中断处继续
5. **提交**：使用 `/commit` 创建符合约定的提交

### Agent 文件

`.agents/` 目录存放 AI 生成的产物：

- **`.agents/plans/`** - 功能规格与实现计划
- **`.agents/scratches/`** - 临时笔记与探索
- **`.agents/justifications/`** - 决策理由与技术论证

这些文件使用唯一 ID 格式（`{word}-{word}-{word}-{slug}.md`）以避免冲突。