import {
  App,
  type McpUiHostContextChangedNotification,
} from "@modelcontextprotocol/ext-apps";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { ApplicationManifest } from "../types/application-manifest.js";
import { OperationTypeNode, type FormattedExecutionResult } from "graphql";
import type { ApolloLink } from "@apollo/client";
import { print } from "@apollo/client/utilities";
import { cacheAsync, invariant } from "../utilities/index.js";
import type { ApolloMcpServerApps } from "./types.js";

type ExecuteQueryCallToolResult = Omit<CallToolResult, "structuredContent"> & {
  structuredContent: FormattedExecutionResult;
  _meta?: { structuredContent?: FormattedExecutionResult };
};

interface ConnectToHostResult {
  structuredContent: ApolloMcpServerApps.StructuredContent;
  toolInput: Record<string, unknown> | undefined;
  _meta: ApolloMcpServerApps.Meta | undefined;
}

export type ConnectToHostImplementation = (
  app: App
) => Promise<ConnectToHostResult>;

/** @internal */
export class McpAppManager {
  readonly app: App;

  #connectToHost: ConnectToHostImplementation;

  #hostContextCallbacks = new Set<
    (params: McpUiHostContextChangedNotification["params"]) => void
  >();

  constructor(
    manifest: ApplicationManifest,
    connectToHost: ConnectToHostImplementation
  ) {
    this.app = new App({ name: manifest.name, version: manifest.appVersion });
    this.#connectToHost = connectToHost;
  }

  onHostContextChanged(
    cb: (params: McpUiHostContextChangedNotification["params"]) => void
  ) {
    this.#hostContextCallbacks.add(cb);

    return () => {
      this.#hostContextCallbacks.delete(cb);
    };
  }

  connect = cacheAsync(async () => {
    this.app.onhostcontextchanged = (params) => {
      this.#hostContextCallbacks.forEach((cb) => cb(params));
    };

    const { structuredContent, _meta, toolInput } = await this.#connectToHost(
      this.app
    );

    return {
      structuredContent: {
        ...structuredContent,
        ..._meta?.structuredContent,
      },
      toolInput,
      // Some hosts do not provide toolInfo in the ui/initialize response, so we
      // fallback to `_meta.toolName` provided by Apollo MCP server if the value
      // is not available.
      toolName:
        this.app.getHostContext()?.toolInfo?.tool.name ??
        _meta?.toolName ??
        // Some hosts do not forward `_meta` nor do they provide `toolInfo`. Our
        // MCP server provides `toolName` in `structuredContent` as a workaround
        // that we can use if all else fails
        structuredContent.toolName,
      _meta,
    };
  });

  close() {
    return this.app.close();
  }

  async executeOperation({
    query,
    variables,
    operationType,
    operationName,
  }: ApolloLink.Operation) {
    operationName ??= "(anonymous)";

    invariant(
      operationType !== OperationTypeNode.SUBSCRIPTION,
      `Subscriptions are not supported and cannot be executed. Tried to execute ${operationName}.`
    );

    const result = (await this.app.callServerTool({
      name:
        operationType === OperationTypeNode.MUTATION ?
          "execute_mutation"
        : "execute_query",
      arguments: { query: print(query), variables },
    })) as ExecuteQueryCallToolResult;

    return {
      ...result.structuredContent,
      ...result._meta?.structuredContent,
    };
  }
}
