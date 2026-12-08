import { expect, test, vi } from "vitest";
import { gql, InMemoryCache } from "@apollo/client";
import { execute } from "@apollo/client/link";
import {
  eachHostEnv,
  mockApplicationManifest,
  ObservableStream,
  spyOnConsole,
} from "../../testing/internal/index.js";
import { ToolCallLink } from "../ToolCallLink.js";

eachHostEnv((setupHost, ApolloClient) => {
  test("merges _meta.structuredContent into result for @private fields", async () => {
    using _ = spyOnConsole("debug");
    const query = gql`
      query GreetingQuery {
        greeting @private
      }
    `;

    const client = new ApolloClient({
      cache: new InMemoryCache(),
      manifest: mockApplicationManifest(),
    });

    using env = await setupHost({
      client,
      toolCall: {
        name: "GetProduct",
        result: { structuredContent: { result: { data: { product: null } } } },
      },
    });
    const { host, params } = env;

    host.sendToolInput(params.toolInput);
    host.sendToolResult(params.toolResult);

    host.mockToolCall("execute_query", () => ({
      structuredContent: {},
      _meta: {
        structuredContent: { data: { greeting: "Hello, private world" } },
      },
    }));

    await client.connect();

    const observable = execute(new ToolCallLink(), { query }, { client });
    const stream = new ObservableStream(observable);

    await expect(stream).toEmitValue({
      data: { greeting: "Hello, private world" },
    });

    await expect(stream).toComplete();
  });

  test("delegates query execution to MCP host", async () => {
    using _ = spyOnConsole("debug");
    const query = gql`
      query GreetingQuery {
        greeting
      }
    `;

    const client = new ApolloClient({
      cache: new InMemoryCache(),
      manifest: mockApplicationManifest(),
    });

    using env = await setupHost({
      client,
      toolCall: {
        name: "GetProduct",
        result: { structuredContent: { result: { data: { product: null } } } },
      },
    });
    const { host, params } = env;

    host.sendToolInput(params.toolInput);
    host.sendToolResult(params.toolResult);

    host.mockToolCall("execute_query", () => ({
      structuredContent: {
        data: { greeting: "Hello, world" },
      },
    }));

    await client.connect();

    const observable = execute(new ToolCallLink(), { query }, { client });
    const stream = new ObservableStream(observable);

    await expect(stream).toEmitValue({
      data: { greeting: "Hello, world" },
    });

    await expect(stream).toComplete();
  });

  test("calls execute_mutation tool for mutations", async () => {
    using _ = spyOnConsole("debug");
    const query = gql`
      mutation SayHello {
        sayHello
      }
    `;

    const client = new ApolloClient({
      cache: new InMemoryCache(),
      manifest: mockApplicationManifest(),
    });

    using env = await setupHost({
      client,
      toolCall: {
        name: "GetProduct",
        result: { structuredContent: { result: { data: { product: null } } } },
      },
    });
    const { host, params } = env;

    host.sendToolInput(params.toolInput);
    host.sendToolResult(params.toolResult);

    const executeQuery = vi.fn();
    const executeMutation = vi.fn(() => ({
      structuredContent: { data: { sayHello: "Hello!" } },
    }));
    host.mockToolCall("execute_query", executeQuery);
    host.mockToolCall("execute_mutation", executeMutation);

    await client.connect();

    const observable = execute(new ToolCallLink(), { query }, { client });
    const stream = new ObservableStream(observable);

    await expect(stream).toEmitValue({ data: { sayHello: "Hello!" } });
    await expect(stream).toComplete();
    expect(executeMutation).toHaveBeenCalledTimes(1);
    expect(executeQuery).not.toHaveBeenCalled();
  });
});
