(() => {
  "use strict";

  const assert = require("node:assert/strict");

  const target =
    typeof wsModule !== "undefined" ? wsModule : process.argv[2];

  if (!target) {
    throw new Error("请通过 wsModule 或命令行第一个参数注入编译产物路径");
  }

  const ws = typeof target === "string" ? require(target) : target;

  const {
    redactSensitiveText,
    capRedactedText,
    safeSlice,
    redactStructuredValue,
    serializeRedactedJson,
  } = ws;

  const MASK = "[REDACTED]";
  const TRACE = "traceId=TRACE_OK";

  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try {
      fn();
      passed += 1;
      console.log(`PASS ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL ${name}`);
      console.error(error && error.stack ? error.stack : error);
    }
  }

  function assertWellFormed(value, label = "字符串") {
    assert.equal(typeof value, "string", `${label} 必须为字符串`);

    for (let i = 0; i < value.length; i += 1) {
      const code = value.charCodeAt(i);

      if (code >= 0xd800 && code <= 0xdbff) {
        assert.ok(
          i + 1 < value.length,
          `${label} 存在末尾孤立高代理项，位置 ${i}`,
        );

        const low = value.charCodeAt(i + 1);

        assert.ok(
          low >= 0xdc00 && low <= 0xdfff,
          `${label} 存在孤立高代理项，位置 ${i}`,
        );

        i += 1;
      } else {
        assert.ok(
          code < 0xdc00 || code > 0xdfff,
          `${label} 存在孤立低代理项，位置 ${i}`,
        );
      }
    }
  }

  function assertStructuredWellFormed(value) {
    if (typeof value === "string") {
      assertWellFormed(value, "结构化字符串");
      return;
    }

    if (value === null || typeof value !== "object") return;

    for (const key of Object.keys(value)) {
      assertWellFormed(key, "结构化键");
      assertStructuredWellFormed(value[key]);
    }
  }

  function assertNoLeak(value, forbidden) {
    for (const sentinel of forbidden) {
      assert.ok(
        !value.includes(sentinel),
        `敏感哨兵残留：${JSON.stringify(sentinel)}；结果：${JSON.stringify(value)}`,
      );
    }
  }

  function assertKept(value, expected) {
    for (const suffix of expected) {
      assert.ok(
        value.includes(suffix),
        `非敏感内容丢失：${JSON.stringify(suffix)}；结果：${JSON.stringify(value)}`,
      );
    }
  }

  function assertCap(input, budget, forbidden = []) {
    const result = capRedactedText(input, budget);

    assert.equal(typeof result, "string");
    assert.ok(
      result.length <= Math.max(0, Math.floor(budget)),
      `cap 超出预算：${result.length} > ${budget}`,
    );

    assertWellFormed(result, `cap(${budget})`);
    assertNoLeak(result, forbidden);

    assert.equal(
      capRedactedText(result, budget),
      result,
      `cap(${budget}) 重复执行不幂等`,
    );

    assert.equal(
      redactSensitiveText(result),
      result,
      `cap(${budget}) 的输出未达到脱敏固定点`,
    );

    return result;
  }

  function assertJson(input, budget, forbidden = []) {
    const result = serializeRedactedJson(input, budget);

    const limit = Number.isFinite(budget)
      ? Math.floor(budget)
      : 8000;

    assert.equal(typeof result, "string");

    if (limit <= 0) {
      assert.equal(result, "");
      return undefined;
    }

    assert.ok(
      result.length > 0 && result.length <= limit,
      `serialize 超出预算：${result.length} > ${limit}`,
    );

    assertWellFormed(result, `serialize(${String(budget)})`);
    assertNoLeak(result, forbidden);

    const parsed = JSON.parse(result);

    assertStructuredWellFormed(parsed);

    assert.equal(
      serializeRedactedJson(input, budget),
      result,
      `serialize(${String(budget)}) 输出不确定`,
    );

    return parsed;
  }

  function textCase(name, input, forbidden, preserved = []) {
    test(name, () => {
      const result = redactSensitiveText(input);

      assert.equal(typeof result, "string");
      assertWellFormed(result);
      assertNoLeak(result, forbidden);
      assertKept(result, preserved);

      assert.ok(
        result.includes(MASK),
        `未输出脱敏标记：${JSON.stringify(result)}`,
      );

      assert.equal(
        redactSensitiveText(result),
        result,
        "文本重复脱敏不幂等",
      );

      const structured = redactStructuredValue({ message: input });

      assert.equal(
        structured.message,
        result,
        "结构化字符串与直接文本脱敏结果不一致",
      );

      assert.deepEqual(
        redactStructuredValue(structured),
        structured,
        "结构化重复脱敏不幂等",
      );

      const json = assertJson(
        { message: input },
        Math.max(8192, result.length * 4 + 128),
        forbidden,
      );

      assert.equal(json.message, result);

      const budgets = new Set([
        0,
        1,
        2,
        5,
        10,
        11,
        12,
        13,
        14,
        16,
        20,
        24,
        31,
        32,
        48,
        64,
        96,
        128,
        Math.max(0, result.length - 1),
        result.length,
        result.length + 1,
      ]);

      for (const budget of budgets) {
        assertCap(input, budget, forbidden);
      }

      assert.equal(
        capRedactedText(input, result.length + 1),
        result,
        "预算充足时不应改变完整脱敏结果",
      );
    });
  }

  test("00 / 五个导出函数完整", () => {
    for (const name of [
      "redactSensitiveText",
      "capRedactedText",
      "safeSlice",
      "redactStructuredValue",
      "serializeRedactedJson",
    ]) {
      assert.equal(typeof ws[name], "function", `缺少导出 ${name}`);
    }
  });

  textCase(
    "01 / JSON password 含空格",
    '{"password":"alpha beta gamma"}',
    ["alpha", "beta", "gamma"],
  );

  textCase(
    "01 / JSON cookie",
    '{"cookie":"SESSION_SECRET_123"}',
    ["SESSION_SECRET_123"],
  );

  textCase(
    "01 / passwd 双引号",
    'passwd="PRIVATE_VALUE_456"',
    ["PRIVATE_VALUE_456"],
  );

  textCase(
    "01 / Authorization Basic",
    "Authorization: Basic PRIVATE_VALUE_789",
    ["PRIVATE_VALUE_789"],
  );

  textCase(
    "01 / password 未闭合双引号",
    'password="TAIL_SECRET_000',
    ["TAIL_SECRET_000"],
  );

  textCase(
    "01 / password 未闭合单引号",
    "password='TAIL_SECRET_SINGLE",
    ["TAIL_SECRET_SINGLE"],
  );

  textCase(
    "02 / session_id",
    '{"session_id":"PRIVATE_VALUE_001"}',
    ["PRIVATE_VALUE_001"],
  );

  textCase(
    "02 / Authorization Digest 完整参数",
    'Authorization: Digest username="u", nonce="PRIVATE_NONCE", response="PRIVATE_RESPONSE"',
    ['username="u"', "PRIVATE_NONCE", "PRIVATE_RESPONSE"],
  );

  textCase(
    "02 / Authorization Digest 多行参数",
    'Authorization: Digest username="u",\n nonce="PRIVATE_NONCE_2",\n response="PRIVATE_RESPONSE_2"',
    ["PRIVATE_NONCE_2", "PRIVATE_RESPONSE_2"],
  );

  textCase(
    "02 / Cookie 多个键值",
    "Cookie: a=FIRST; b=PRIVATE_TAIL",
    ["FIRST", "PRIVATE_TAIL"],
  );

  textCase(
    "02 / Set-Cookie 多个属性",
    "Set-Cookie: sid=COOKIE_FIRST; other=COOKIE_SECOND; HttpOnly",
    ["COOKIE_FIRST", "COOKIE_SECOND"],
  );

  textCase(
    "02 / Cookie 首值带引号及后续 cookie",
    'Cookie="COOKIE_FIRST_Q"; b=COOKIE_SECOND_Q',
    ["COOKIE_FIRST_Q", "COOKIE_SECOND_Q"],
  );

  textCase(
    "03 / 错误前缀中的 token 对象",
    'Error: {"token":{"value":"PRIVATE_VALUE"}} traceId=TRACE_OK',
    ["PRIVATE_VALUE"],
    ["Error:", TRACE],
  );

  textCase(
    "03 / token 数组",
    '{"token":["PRIVATE_ARRAY_VALUE"]}',
    ["PRIVATE_ARRAY_VALUE"],
  );

  textCase(
    "03 / token 深层混合容器",
    'Error: {"token":{"a":[{"b":{"c":["DEEP_CANARY"]}}]}} traceId=TRACE_OK',
    ["DEEP_CANARY"],
    [TRACE],
  );

  textCase(
    "03 / token 多行数组",
    'Error: {"token":[\n  "MULTI_FIRST",\n  {"value":"MULTI_SECOND"}\n]} traceId=TRACE_OK',
    ["MULTI_FIRST", "MULTI_SECOND"],
    [TRACE],
  );

  textCase(
    "03 / token 未闭合跨行字符串",
    'token="first\nPRIVATE_VALUE',
    ["first", "PRIVATE_VALUE"],
  );

  textCase(
    "03 / 未闭合多行容器必须保守遮蔽",
    'prefix token={\n"value":"UNCLOSED_OBJECT_CANARY",\n"more":["UNCLOSED_ARRAY_CANARY"',
    ["UNCLOSED_OBJECT_CANARY", "UNCLOSED_ARRAY_CANARY"],
    ["prefix"],
  );

  textCase(
    "03 / 容器内引号中的括号不能提前结束遮蔽",
    'Error: {"token":{"hint":"} ]","value":"BRACKET_CANARY"}} traceId=TRACE_OK',
    ["BRACKET_CANARY"],
    [TRACE],
  );

  textCase(
    "03 / 2048 层嵌套使用显式栈",
    "Error: token=" +
      "[".repeat(2048) +
      '"DEEP_STACK_CANARY"' +
      "]".repeat(2048) +
      " traceId=TRACE_OK",
    ["DEEP_STACK_CANARY"],
    [TRACE],
  );

  textCase(
    "04 / authorization 等号 Basic",
    "authorization=Basic PRIVATE_BASIC_EQ",
    ["PRIVATE_BASIC_EQ"],
  );

  textCase(
    "04 / 双引号 Authorization 冒号 Basic",
    '"Authorization": Basic PRIVATE_BASIC_DQ',
    ["PRIVATE_BASIC_DQ"],
  );

  textCase(
    "04 / 单引号 authorization 等号 Basic",
    "'authorization'=Basic PRIVATE_BASIC_SQ",
    ["PRIVATE_BASIC_SQ"],
  );

  textCase(
    "05 / 双重序列化 Authorization",
    JSON.stringify(
      JSON.stringify({
        Authorization: "Basic PRIVATE_DOUBLE_AUTH",
      }),
    ),
    ["PRIVATE_DOUBLE_AUTH"],
  );

  textCase(
    "05 / 双重序列化 password",
    JSON.stringify(
      JSON.stringify({
        password: "PRIVATE_DOUBLE_PASSWORD",
        traceId: "TRACE_OK",
      }),
    ),
    ["PRIVATE_DOUBLE_PASSWORD"],
    ["TRACE_OK"],
  );

  textCase(
    "05 / payload 前缀及双重序列化 password",
    "payload=" +
      JSON.stringify(
        JSON.stringify({ password: "PRIVATE_MIXED_PASSWORD" }),
      ) +
      " traceId=TRACE_OK",
    ["PRIVATE_MIXED_PASSWORD"],
    [TRACE],
  );

  textCase(
    "05 / 转义数字 password",
    String.raw`payload="{\"password\":123456}" traceId=TRACE_OK`,
    ["123456"],
    [TRACE],
  );

  textCase(
    "05 / 转义 credential 对象",
    String.raw`payload="{\"credential\":{\"value\":\"PRIVATE_ESC_OBJECT\"}}" traceId=TRACE_OK`,
    ["PRIVATE_ESC_OBJECT"],
    [TRACE],
  );

  textCase(
    "05 / 转义 privateKey 数组",
    String.raw`payload="{\"privateKey\":[\"PRIVATE_ESC_ARRAY_1\",\"PRIVATE_ESC_ARRAY_2\"]}" traceId=TRACE_OK`,
    ["PRIVATE_ESC_ARRAY_1", "PRIVATE_ESC_ARRAY_2"],
    [TRACE],
  );

  textCase(
    "05 / 转义对象内嵌数组与对象",
    String.raw`payload="{\"credential\":{\"items\":[{\"value\":\"ESC_NESTED_CANARY\"}]}}" traceId=TRACE_OK`,
    ["ESC_NESTED_CANARY"],
    [TRACE],
  );

  textCase(
    "06 / 转义 credential 实际跨行",
    String.raw`payload="{\"credential\":{
  \"value\":\"ESC_REAL_NEWLINE_CANARY\"
}}" traceId=TRACE_OK`,
    ["ESC_REAL_NEWLINE_CANARY"],
    [TRACE],
  );

  textCase(
    "06 / 转义 credential 编码换行",
    String.raw`payload="{\"credential\":\n  {\n    \"value\":\"ESC_ENCODED_NEWLINE_CANARY\"\n  }\n}" traceId=TRACE_OK`,
    ["ESC_ENCODED_NEWLINE_CANARY"],
    [TRACE],
  );

  textCase(
    "06 / 格式化 JSON 再序列化",
    "payload=" +
      JSON.stringify(
        JSON.stringify(
          {
            credential: {
              nested: ["PRETTY_JSON_CANARY"],
            },
          },
          null,
          2,
        ),
      ) +
      " traceId=TRACE_OK",
    ["PRETTY_JSON_CANARY"],
    [TRACE],
  );

  textCase(
    "06 / client_secret 复合字段",
    'client_secret="CLIENT_SECRET_CANARY" traceId=TRACE_OK',
    ["CLIENT_SECRET_CANARY"],
    [TRACE],
  );

  textCase(
    "06 / 转义 client_secret_v2",
    String.raw`payload="{\"client_secret_v2\":\"ESC_COMPOUND_CANARY\"}" traceId=TRACE_OK`,
    ["ESC_COMPOUND_CANARY"],
    [TRACE],
  );

  textCase(
    "06 / 普通复合字段对象",
    'client_secret_v2={"value":"COMPOUND_OBJECT_CANARY"} traceId=TRACE_OK',
    ["COMPOUND_OBJECT_CANARY"],
    [TRACE],
  );

  textCase(
    "06 / 普通复合字段多行容器",
    'client_secret_v2={\n  "value":"COMPOUND_MULTILINE_CANARY",\n  "items":["COMPOUND_SECOND_CANARY"]\n} traceId=TRACE_OK',
    ["COMPOUND_MULTILINE_CANARY", "COMPOUND_SECOND_CANARY"],
    [TRACE],
  );

  textCase(
    "07 / Authorization 覆盖多行 payload",
    'Authorization: demo payload={"client_secret_v2":{\n"value":"G22_CANARY"}}',
    ["G22_CANARY"],
  );

  textCase(
    "07 / Authorization 多行容器之后保留独立日志行",
    'Authorization: demo payload={"client_secret_v2":{\n"value":"G22_CANARY"}}\ntraceId=TRACE_OK',
    ["G22_CANARY"],
    [TRACE],
  );

  textCase(
    "07 / msg 内转义 client_secret_v2",
    String.raw`msg="client_secret_v2=\"G22_CANARY\"" traceId=TRACE_OK`,
    ["G22_CANARY"],
    [TRACE],
  );

  textCase(
    "08 / Authorization Bearer 后接多行对象",
    'Authorization: Bearer client_secret_v2={\n"value":"G23_CANARY"}',
    ["G23_CANARY"],
  );

  textCase(
    "08 / 普通字段名及转义值",
    String.raw`log "client_secret_v2":\"G23_CANARY\" traceId=TRACE_OK`,
    ["G23_CANARY"],
    ["log", TRACE],
  );

  textCase(
    "08 / 未闭合值中的伪造脱敏标记前缀",
    'password="[REDACTED] G23_CANARY',
    ["G23_CANARY"],
  );

  textCase(
    "08 / 跨行伪造脱敏标记前缀",
    'password="[REDACTED]\nG23_MULTILINE_CANARY',
    ["G23_MULTILINE_CANARY"],
  );

  textCase(
    "09 / access_token Bearer",
    "access_token=Bearer G24_CANARY",
    ["G24_CANARY"],
  );

  textCase(
    "09 / Cookie 等号包含多个键值",
    "Cookie=sid=demo; auth=G24_CANARY",
    ["G24_CANARY"],
  );

  textCase(
    "09 / 不对称转义字段及值",
    String.raw`log "client_secret_v2\":\"G24_CANARY\" traceId=TRACE_OK`,
    ["G24_CANARY"],
    ["log", TRACE],
  );

  test("09 / 结构化 Authorization 动态键", () => {
    const input = {
      "Authorization: Bearer G24_CANARY": "x",
      callId: "call-00000001",
    };

    const result = redactStructuredValue(input);
    const serialized = JSON.stringify(result);

    assert.equal(Object.getPrototypeOf(result), null);
    assertNoLeak(serialized, ["G24_CANARY"]);
    assert.ok(serialized.includes(MASK));
    assert.equal(result.callId, "call-00000001");

    assert.deepEqual(redactStructuredValue(result), result);

    assertJson(input, 1024, ["G24_CANARY"]);

    const text = redactSensitiveText(JSON.stringify(input));

    assertNoLeak(text, ["G24_CANARY"]);
    assert.equal(redactSensitiveText(text), text);
    assert.doesNotThrow(() => JSON.parse(text));
  });

  textCase(
    "10 / 引号 access_token 等号 Bearer",
    'log "access_token"=Bearer G25_CANARY',
    ["G25_CANARY"],
    ["log"],
  );

  textCase(
    "10 / 引号 Cookie 等号多个键值",
    'log "Cookie"=a=1; sid=G25_CANARY',
    ["G25_CANARY"],
    ["log"],
  );

  textCase(
    "10 / 不对称转义字段及普通引号值",
    String.raw`log "client_secret_v2\": "G25_CANARY" traceId=TRACE_OK`,
    ["G25_CANARY"],
    ["log", TRACE],
  );

  textCase(
    "10 / 不对称转义 access_token 及裸值",
    String.raw`log "access_token\":G25_CANARY traceId=TRACE_OK`,
    ["G25_CANARY"],
    ["log", TRACE],
  );

  test("10 / Bearer 与 sk 动态键均必须脱敏", () => {
    const input = {
      "Bearer G25_CANARY": "x",
      "sk-G25_CANARY": "y",
      normal: "SAFE_VALUE",
    };

    const result = redactStructuredValue(input);
    const serialized = JSON.stringify(result);

    assert.equal(Object.getPrototypeOf(result), null);
    assertNoLeak(serialized, ["G25_CANARY"]);
    assert.ok(serialized.includes(MASK));
    assert.equal(result.normal, "SAFE_VALUE");

    for (const key of Object.keys(result)) {
      assertNoLeak(key, ["G25_CANARY"]);
    }

    assert.deepEqual(redactStructuredValue(result), result);

    const text = redactSensitiveText(JSON.stringify(input));

    assertNoLeak(text, ["G25_CANARY"]);
    assert.equal(redactSensitiveText(text), text);
    assert.equal(JSON.parse(text).normal, "SAFE_VALUE");

    assertJson(input, 1024, ["G25_CANARY"]);
  });

  test("11 / task 与 call 标识符保真", () => {
    const ids = [
      "task-00000001",
      "call-sk-00000001",
      "call_sk-00000001",
      "run-call-sk-00000001",
      "node_call_sk-00000001",
    ];

    for (const id of ids) {
      assert.equal(redactSensitiveText(id), id);
      assert.equal(capRedactedText(id, 256), id);
      assert.equal(redactStructuredValue(id), id);
    }

    const combined = ids.join(" ");

    assert.equal(redactSensitiveText(combined), combined);

    const input = {
      callId: "call-sk-00000001",
      runId: "call_sk-00000001",
      nodeId: "task-00000001",
    };

    const parsed = assertJson(input, 1024);

    assert.deepEqual(parsed, input);
  });

  textCase(
    "11 / 独立 sk 凭据必须遮蔽",
    "prefix sk-12345678 finished",
    ["sk-12345678", "12345678"],
    ["prefix", "finished"],
  );

  test("11 / 同一文本内标识符与独立 sk 不互相影响", () => {
    const input =
      "task-00000001 call-sk-00000001 call_sk-00000001 sk-87654321 finished";

    const result = redactSensitiveText(input);

    assertNoLeak(result, ["sk-87654321", "87654321"]);

    assertKept(result, [
      "task-00000001",
      "call-sk-00000001",
      "call_sk-00000001",
      "finished",
      MASK,
    ]);

    assert.equal(redactSensitiveText(result), result);
  });

  textCase(
    "12 / 裸值脱敏保留 finished",
    "password=demo finished",
    ["demo"],
    ["finished"],
  );

  textCase(
    "12 / 闭合双引号保留 traceId",
    'password="demo" traceId=TRACE_OK',
    ["demo"],
    [TRACE],
  );

  textCase(
    "12 / 闭合单引号保留 traceId",
    "passwd='demo value' traceId=TRACE_OK",
    ["demo", "value"],
    [TRACE],
  );

  textCase(
    "12 / 多个独立敏感字段及非敏感后缀",
    'password=FIRST_CANARY token="SECOND_CANARY" privateKey=["THIRD_CANARY"] finished traceId=TRACE_OK',
    ["FIRST_CANARY", "SECOND_CANARY", "THIRD_CANARY"],
    ["finished", TRACE],
  );

  textCase(
    "12 / 引号内转义引号不得提前结束值",
    String.raw`password="FIRST_SECRET \" SECOND_SECRET" traceId=TRACE_OK`,
    ["FIRST_SECRET", "SECOND_SECRET"],
    [TRACE],
  );

  test("12 / 裸值输出固定点及精确保尾", () => {
    const input = "password=demo finished";
    const expected = "password=[REDACTED] finished";

    let current = input;

    for (let i = 0; i < 20; i += 1) {
      current = redactSensitiveText(current);
      assert.equal(current, expected);
    }
  });

  test("12 / 闭合引号输出固定点及精确保尾", () => {
    const input = 'password="demo" traceId=TRACE_OK';
    const expected = 'password="[REDACTED]" traceId=TRACE_OK';

    let current = input;

    for (let i = 0; i < 20; i += 1) {
      current = redactSensitiveText(current);
      assert.equal(current, expected);
    }
  });

  test("12 / 已脱敏标记不重复扩张", () => {
    const stable = [
      "[REDACTED]",
      "password=[REDACTED] finished",
      'password="[REDACTED]" traceId=TRACE_OK',
      "Authorization: [REDACTED]",
      "Cookie=[REDACTED]",
      "Bearer [REDACTED]",
      '{"password":"[REDACTED]"}',
    ];

    for (const input of stable) {
      const once = redactSensitiveText(input);

      assert.equal(once, input);
      assert.equal(redactSensitiveText(once), once);
    }
  });

  test("12 / cap 遍历每一个截断边界", () => {
    const cases = [
      {
        input: "password=CAP_SECRET_A finished " + "x".repeat(80),
        forbidden: ["CAP_SECRET_A"],
      },
      {
        input:
          'password="CAP_SECRET_B" traceId=TRACE_OK ' +
          "y".repeat(80),
        forbidden: ["CAP_SECRET_B"],
      },
      {
        input:
          'Error: {"token":{"v":"CAP_SECRET_C"}} traceId=TRACE_OK ' +
          "z".repeat(80),
        forbidden: ["CAP_SECRET_C"],
      },
      {
        input:
          String.raw`payload="{\"password\":\"CAP_SECRET_D\"}" traceId=TRACE_OK ` +
          "q".repeat(80),
        forbidden: ["CAP_SECRET_D"],
      },
      {
        input:
          "Authorization: Bearer CAP_SECRET_E\ntraceId=TRACE_OK " +
          "p".repeat(80),
        forbidden: ["CAP_SECRET_E"],
      },
      {
        input:
          JSON.stringify({
            password: "CAP_SECRET_F",
            message: "😀中文🧪".repeat(20),
          }),
        forbidden: ["CAP_SECRET_F"],
      },
    ];

    for (const item of cases) {
      const clean = redactSensitiveText(item.input);

      for (let budget = 0; budget <= clean.length + 5; budget += 1) {
        assertCap(item.input, budget, item.forbidden);
      }
    }
  });

  test("13 / safeSlice 代理对边界", () => {
    const input = "A😀B🧪C";

    assert.equal(safeSlice(input, 0), "");
    assert.equal(safeSlice(input, 1), "A");
    assert.equal(safeSlice(input, 2), "A");
    assert.equal(safeSlice(input, 3), "A😀");
    assert.equal(safeSlice(input, 4), "A😀B");
    assert.equal(safeSlice(input, 5), "A😀B");
    assert.equal(safeSlice(input, 6), "A😀B🧪");
    assert.equal(safeSlice(input, 7), input);
    assert.equal(safeSlice(input, 100), input);

    assert.equal(safeSlice("😀", 1), "");
    assert.equal(safeSlice("😀", 2), "😀");
    assert.equal(safeSlice(input, 2.9), "A");
    assert.equal(safeSlice(input, -1), "");
    assert.equal(safeSlice(input, NaN), "");
    assert.equal(safeSlice(input, Infinity), input);

    for (let budget = 0; budget <= input.length + 2; budget += 1) {
      const result = safeSlice(input, budget);

      assert.ok(result.length <= budget);
      assertWellFormed(result);
      assert.equal(safeSlice(result, budget), result);
    }
  });

  test("13 / safeSlice 修复原有孤立代理项", () => {
    const malformed = "A\uD800B\uDC00C😀D\uDFFF";

    assert.equal(
      safeSlice(malformed, 100),
      "A\uFFFDB\uFFFDC😀D\uFFFD",
    );

    for (let budget = 0; budget <= malformed.length + 3; budget += 1) {
      const result = safeSlice(malformed, budget);
      assertWellFormed(result);
      assert.ok(result.length <= budget);
      assert.equal(safeSlice(result, budget), result);
    }
  });

  test("13 / cap Unicode 全边界及异常输入", () => {
    const inputs = [
      "😀".repeat(30),
      "中文😀🧪𠮷".repeat(15),
      "X\uD800Y\uDC00Z😀".repeat(12),
      'password="UNICODE_SECRET" 😀🧪中文'.repeat(5),
      'prefix {"token":"UNICODE_SECRET"} 😀🧪'.repeat(4),
    ];

    for (const input of inputs) {
      const clean = redactSensitiveText(input);

      assertWellFormed(clean);

      for (let budget = 0; budget <= clean.length + 4; budget += 1) {
        assertCap(input, budget, ["UNICODE_SECRET"]);
      }
    }

    assert.equal(capRedactedText("anything", -1), "");
    assert.equal(capRedactedText("anything", NaN), "");
    assert.equal(capRedactedText("😀", Infinity), "😀");
  });

  test("13 / serialize 逐预算合法 JSON 与 Unicode 安全", () => {
    const input = {
      callId: "call-sk-00000001",
      toolName: "工具😀",
      ok: false,
      errorCode: "E_🧪",
      approvalId: "approval-1",
      runId: "run-1",
      nodeId: "node-1",
      status: "failed",
      password: "SERIALIZE_UNICODE_SECRET",
      payload: {
        text: '😀🧪中文"\\\n\t'.repeat(100),
        malformed: "A\uD800B\uDC00C",
      },
    };

    for (let budget = 0; budget <= 384; budget += 1) {
      assertJson(input, budget, ["SERIALIZE_UNICODE_SECRET"]);
    }

    const complete = assertJson(input, 20000, [
      "SERIALIZE_UNICODE_SECRET",
    ]);

    assert.equal(complete.password, MASK);
    assert.equal(complete.payload.malformed, "A\uFFFDB\uFFFDC");
    assert.equal(complete.payload.text, input.payload.text);
  });

  test("13 / serialize 非对象根节点逐预算", () => {
    const values = [
      "😀🧪中文".repeat(100),
      ["😀".repeat(200), "password=ROOT_ARRAY_SECRET"],
      null,
      true,
      123456789,
      undefined,
      NaN,
      Infinity,
    ];

    for (const value of values) {
      for (let budget = 0; budget <= 96; budget += 1) {
        assertJson(value, budget, ["ROOT_ARRAY_SECRET"]);
      }
    }
  });

  test("13 / serialize NaN 与 Infinity 预算终止", () => {
    const input = {
      callId: "call-sk-00000001",
      password: "NONFINITE_BUDGET_SECRET",
      payload: '😀"\\\n'.repeat(10000),
    };

    for (const budget of [NaN, Infinity, -Infinity]) {
      const result = assertJson(input, budget, [
        "NONFINITE_BUDGET_SECRET",
      ]);

      assert.equal(result.callId, "call-sk-00000001");
      assert.equal(result.truncated, true);
    }
  });

  test("13 / serialize 小数预算及极小预算", () => {
    const input = {
      password: "TINY_BUDGET_SECRET",
      payload: "x".repeat(500),
    };

    for (const budget of [
      -100,
      -1,
      0,
      0.5,
      1,
      1.9,
      2,
      2.9,
      3,
      5,
      10,
      17,
      18,
      20,
      31.9,
      32,
      63.8,
    ]) {
      assertJson(input, budget, ["TINY_BUDGET_SECRET"]);
    }

    assert.equal(serializeRedactedJson(input, 0), "");
    assert.equal(serializeRedactedJson(input, 1), "0");
    assert.equal(serializeRedactedJson(input, 2), "{}");
  });

  test("13 / 200 字符总预算保留全部短关联字段", () => {
    const associations = {
      callId: "call-1",
      toolName: "shell",
      ok: false,
      errorCode: "E_1",
      approvalId: "ap-1",
      runId: "run-1",
      nodeId: "node-1",
      status: "failed",
    };

    const input = Object.assign({}, associations, {
      payload: "x".repeat(10000),
      password: "ASSOCIATION_200_SECRET",
    });

    const parsed = assertJson(input, 200, [
      "ASSOCIATION_200_SECRET",
    ]);

    for (const [key, expected] of Object.entries(associations)) {
      assert.equal(parsed[key], expected, `关联字段 ${key} 丢失`);
    }

    assert.equal(parsed.truncated, true);
  });

  test("13 / 关联字段恰好 200 个 UTF-16 单元时完整保留", () => {
    const longId = "x".repeat(198) + "😀";

    assert.equal(longId.length, 200);

    const input = {
      callId: longId,
      payload: "y".repeat(10000),
      token: "LONG_ASSOCIATION_SECRET",
    };

    const exactBudget = JSON.stringify({ callId: longId }).length;

    const exact = assertJson(input, exactBudget, [
      "LONG_ASSOCIATION_SECRET",
    ]);

    assert.equal(exact.callId, longId);

    const larger = assertJson(input, 512, [
      "LONG_ASSOCIATION_SECRET",
    ]);

    assert.equal(larger.callId, longId);
    assert.equal(larger.truncated, true);
  });

  test("13 / 多个关联字符串分别保留 200 字符", () => {
    const keys = [
      "callId",
      "toolName",
      "errorCode",
      "approvalId",
      "runId",
      "nodeId",
      "status",
    ];

    const input = {
      ok: false,
      payload: "p".repeat(20000),
      credential: "MANY_ASSOCIATION_SECRET",
    };

    for (const key of keys) {
      input[key] = "a".repeat(198) + "😀";
    }

    const parsed = assertJson(input, 2000, [
      "MANY_ASSOCIATION_SECRET",
    ]);

    assert.equal(parsed.ok, false);

    for (const key of keys) {
      assert.equal(parsed[key], input[key]);
      assert.equal(parsed[key].length, 200);
      assertWellFormed(parsed[key]);
    }
  });

  test("13 / 超长关联字段截断时不切断代理对", () => {
    const input = {
      callId: "c".repeat(199) + "😀" + "suffix",
      runId: "r".repeat(198) + "🧪" + "suffix",
      payload: "x".repeat(20000),
    };

    const parsed = assertJson(input, 1024);

    assert.equal(parsed.callId, "c".repeat(199));
    assert.equal(parsed.runId, "r".repeat(198) + "🧪");

    assertWellFormed(parsed.callId);
    assertWellFormed(parsed.runId);
  });

  test("13 / JSON 转义实际成本受硬预算约束", () => {
    const input = {
      callId: "call-escaped-1",
      message: '"\\\n\r\t\u0000😀'.repeat(1000),
      secret: "ESCAPE_BUDGET_SECRET",
    };

    for (let budget = 16; budget <= 512; budget += 7) {
      const parsed = assertJson(input, budget, [
        "ESCAPE_BUDGET_SECRET",
      ]);

      if (budget >= 64) {
        assert.equal(parsed.callId, input.callId);
      }
    }
  });

  test("结构化 / GUI type_text 与 uia_set_value 输入遮蔽", () => {
    const input = {
      actions: [
        {
          type: "type_text",
          text: "GUI_TYPE_TEXT_CANARY",
          target: "editor",
        },
        {
          type: "uia_set_value",
          value: "GUI_UIA_VALUE_CANARY",
          selector: "input",
        },
        {
          type: "click",
          text: "SAFE_CLICK_LABEL",
          value: "SAFE_CLICK_VALUE",
        },
      ],
    };

    const forbidden = [
      "GUI_TYPE_TEXT_CANARY",
      "GUI_UIA_VALUE_CANARY",
    ];

    const result = redactStructuredValue(input);

    assert.equal(result.actions[0].text, MASK);
    assert.equal(result.actions[0].target, "editor");
    assert.equal(result.actions[1].value, MASK);
    assert.equal(result.actions[1].selector, "input");
    assert.equal(result.actions[2].text, "SAFE_CLICK_LABEL");
    assert.equal(result.actions[2].value, "SAFE_CLICK_VALUE");

    assertNoLeak(JSON.stringify(result), forbidden);
    assert.deepEqual(redactStructuredValue(result), result);

    const text = redactSensitiveText(JSON.stringify(input));

    assertNoLeak(text, forbidden);
    assert.equal(redactSensitiveText(text), text);

    const parsed = assertJson(input, 4096, forbidden);

    assert.equal(parsed.actions[0].text, MASK);
    assert.equal(parsed.actions[1].value, MASK);
  });

  test("结构化 / GUI 对象与数组输入整体遮蔽", () => {
    const input = [
      {
        type: "type_text",
        text: { nested: ["GUI_OBJECT_CANARY"] },
      },
      {
        type: "uia_set_value",
        value: ["GUI_ARRAY_CANARY"],
      },
    ];

    const result = redactStructuredValue(input);

    assert.equal(result[0].text, MASK);
    assert.equal(result[1].value, MASK);

    assertJson(input, 1024, [
      "GUI_OBJECT_CANARY",
      "GUI_ARRAY_CANARY",
    ]);
  });

  test("结构化 / 常见敏感字段及复合字段完整覆盖", () => {
    const fields = [
      "apiKey",
      "api_key",
      "api-key",
      "access_token",
      "refreshToken",
      "token",
      "secret",
      "password",
      "passwd",
      "Authorization",
      "Cookie",
      "Set-Cookie",
      "credential",
      "privateKey",
      "private_key",
      "session_id",
      "sessionId",
      "client_secret_v2",
      "serviceAccessTokenV3",
      "nested_private-key_backup",
    ];

    const input = Object.create(null);
    const forbidden = [];

    fields.forEach((key, index) => {
      const sentinel = `FIELD_CANARY_${index}_END`;
      forbidden.push(sentinel);
      input[key] = { nested: [sentinel] };
    });

    input.traceId = "TRACE_OK";

    const result = redactStructuredValue(input);

    assert.equal(Object.getPrototypeOf(result), null);

    for (const key of fields) {
      assert.equal(result[key], MASK, `${key} 未整体遮蔽`);
    }

    assert.equal(result.traceId, "TRACE_OK");
    assertNoLeak(JSON.stringify(result), forbidden);
    assert.deepEqual(redactStructuredValue(result), result);

    assertJson(input, 8192, forbidden);
  });

  test("结构化 / 无原型字典及 __proto__ 防护", () => {
    const input = JSON.parse(
      '{"__proto__":{"polluted":"SAFE_PROTO_DATA","password":"PROTO_SECRET"},"constructor":{"prototype":{"token":"CONSTRUCTOR_SECRET"}},"nested":{"__proto__":{"value":"SAFE_NESTED"}}}',
    );

    const result = redactStructuredValue(input);

    assert.equal(Object.getPrototypeOf(result), null);
    assert.equal(Object.getPrototypeOf(result.__proto__), null);
    assert.equal(Object.getPrototypeOf(result.constructor), null);
    assert.equal(Object.getPrototypeOf(result.nested), null);

    assert.ok(
      Object.prototype.hasOwnProperty.call(result, "__proto__"),
    );

    assert.equal(result.__proto__.polluted, "SAFE_PROTO_DATA");
    assert.equal(result.__proto__.password, MASK);
    assert.equal(result.constructor.prototype.token, MASK);
    assert.equal(result.nested.__proto__.value, "SAFE_NESTED");

    assert.equal(Object.prototype.polluted, undefined);
    assert.equal({}.polluted, undefined);

    assert.deepEqual(redactStructuredValue(result), result);

    const parsed = assertJson(input, 4096, [
      "PROTO_SECRET",
      "CONSTRUCTOR_SECRET",
    ]);

    assert.equal(parsed.__proto__.polluted, "SAFE_PROTO_DATA");
    assert.equal(parsed.__proto__.password, MASK);
    assert.equal({}.polluted, undefined);
  });

  test("结构化 / 循环引用及深度上限", () => {
    const cyclic = {
      callId: "call-cycle",
      password: "CYCLE_CANARY",
    };

    cyclic.self = cyclic;

    const result = redactStructuredValue(cyclic);

    assert.equal(result.self, MASK);
    assert.equal(result.password, MASK);
    assert.equal(result.callId, "call-cycle");

    assertJson(cyclic, 1024, ["CYCLE_CANARY"]);

    let deep = { value: "DEPTH_CANARY" };

    for (let i = 0; i < 100; i += 1) {
      deep = { next: deep };
    }

    const bounded = redactStructuredValue(deep);

    assertNoLeak(JSON.stringify(bounded), ["DEPTH_CANARY"]);
    assert.ok(JSON.stringify(bounded).includes(MASK));

    assert.equal(
      redactStructuredValue("EXPLICIT_DEPTH_CANARY", 9),
      MASK,
    );
  });

  test("结构化 / getter 与 toJSON 不执行", () => {
    let getterCalls = 0;
    let toJsonCalls = 0;

    const input = {
      callId: "call-no-getter",
      toJSON() {
        toJsonCalls += 1;
        return { leaked: "TO_JSON_CANARY" };
      },
    };

    Object.defineProperty(input, "danger", {
      enumerable: true,
      get() {
        getterCalls += 1;
        throw new Error("GETTER_CANARY");
      },
    });

    const result = redactStructuredValue(input);

    assert.equal(result.danger, MASK);
    assert.equal(result.toJSON, null);
    assert.equal(getterCalls, 0);
    assert.equal(toJsonCalls, 0);

    const parsed = assertJson(input, 1024, [
      "GETTER_CANARY",
      "TO_JSON_CANARY",
    ]);

    assert.equal(parsed.callId, "call-no-getter");
    assert.equal(getterCalls, 0);
    assert.equal(toJsonCalls, 0);
  });

  test("结构化 / 超过 256 个字段仍优先保留关联字段", () => {
    const input = Object.create(null);

    for (let i = 0; i < 400; i += 1) {
      input[`payload_${i}`] = "x".repeat(80);
    }

    input.callId = "call-sk-00000001";
    input.toolName = "shell";
    input.ok = false;
    input.errorCode = "E_1";
    input.approvalId = "approval-1";
    input.runId = "run-1";
    input.nodeId = "node-1";
    input.status = "failed";
    input.password = "LATE_FIELD_CANARY";

    const result = redactStructuredValue(input);

    assert.ok(Object.keys(result).length <= 256);

    for (const key of [
      "callId",
      "toolName",
      "ok",
      "errorCode",
      "approvalId",
      "runId",
      "nodeId",
      "status",
    ]) {
      assert.equal(result[key], input[key]);
    }

    const parsed = assertJson(input, 256, [
      "LATE_FIELD_CANARY",
    ]);

    assert.equal(parsed.callId, input.callId);
    assert.equal(parsed.toolName, input.toolName);
    assert.equal(parsed.ok, false);
    assert.equal(parsed.errorCode, input.errorCode);
    assert.equal(parsed.approvalId, input.approvalId);
    assert.equal(parsed.runId, input.runId);
    assert.equal(parsed.nodeId, input.nodeId);
    assert.equal(parsed.status, input.status);
  });

  test("结构化 / 数组遍历数量上限", () => {
    const input = Array.from({ length: 500 }, (_, index) => ({
      index,
      password: `ARRAY_CANARY_${index}_END`,
    }));

    const result = redactStructuredValue(input);

    assert.equal(result.length, 256);

    for (const entry of result) {
      assert.equal(entry.password, MASK);
      assert.equal(Object.getPrototypeOf(entry), null);
    }

    assertNoLeak(JSON.stringify(result), ["ARRAY_CANARY_"]);
    assertJson(input, 512, ["ARRAY_CANARY_"]);
  });

  test("结构化 / 不修改原始输入", () => {
    const input = {
      password: "IMMUTABLE_CANARY",
      nested: [
        {
          type: "type_text",
          text: "IMMUTABLE_GUI_CANARY",
        },
      ],
    };

    const snapshot = JSON.stringify(input);

    Object.freeze(input.nested[0]);
    Object.freeze(input.nested);
    Object.freeze(input);

    const result = redactStructuredValue(input);

    assert.equal(result.password, MASK);
    assert.equal(result.nested[0].text, MASK);
    assert.equal(JSON.stringify(input), snapshot);

    assertJson(input, 1024, [
      "IMMUTABLE_CANARY",
      "IMMUTABLE_GUI_CANARY",
    ]);

    assert.equal(JSON.stringify(input), snapshot);
  });

  test("结构化 / 非 JSON 原生类型安全降级", () => {
    const input = {
      big: BigInt("12345678901234567890"),
      missing: undefined,
      symbol: Symbol("SYMBOL_CANARY"),
      fn: function hidden() {
        return "FUNCTION_CANARY";
      },
      nan: NaN,
      positiveInfinity: Infinity,
      negativeInfinity: -Infinity,
    };

    const parsed = assertJson(input, 4096, [
      "SYMBOL_CANARY",
      "FUNCTION_CANARY",
    ]);

    assert.equal(parsed.big, "12345678901234567890");
    assert.equal(parsed.missing, null);
    assert.equal(parsed.symbol, null);
    assert.equal(parsed.fn, null);
    assert.equal(parsed.nan, null);
    assert.equal(parsed.positiveInfinity, null);
    assert.equal(parsed.negativeInfinity, null);
  });

  test("组合 / 多层 JSON 字符串与结构化动态键", () => {
    const inner = {
      Authorization: "Basic COMBINED_AUTH_CANARY",
      client_secret_v2: {
        value: "COMBINED_SECRET_CANARY",
      },
      "Bearer COMBINED_KEY_CANARY": "x",
      callId: "call-sk-00000001",
      status: "ok",
    };

    const input = JSON.stringify(
      JSON.stringify(JSON.stringify(inner)),
    );

    const forbidden = [
      "COMBINED_AUTH_CANARY",
      "COMBINED_SECRET_CANARY",
      "COMBINED_KEY_CANARY",
    ];

    const result = redactSensitiveText(input);

    assertNoLeak(result, forbidden);
    assert.equal(redactSensitiveText(result), result);

    const decoded = JSON.parse(JSON.parse(JSON.parse(result)));

    assert.equal(decoded.Authorization, MASK);
    assert.equal(decoded.client_secret_v2, MASK);
    assert.equal(decoded.callId, "call-sk-00000001");
    assert.equal(decoded.status, "ok");

    assertJson({ message: input }, 4096, forbidden);
  });

  test("组合 / 结构化字符串内再次包含 JSON", () => {
    const input = {
      callId: "call-sk-00000001",
      message: JSON.stringify({
        credentials: {
          password: "NESTED_STRING_CANARY",
        },
        action: {
          type: "uia_set_value",
          value: "NESTED_GUI_CANARY",
        },
        traceId: "TRACE_OK",
      }),
    };

    const result = redactStructuredValue(input);

    assertNoLeak(JSON.stringify(result), [
      "NESTED_STRING_CANARY",
      "NESTED_GUI_CANARY",
    ]);

    const decoded = JSON.parse(result.message);

    assert.equal(decoded.credentials, MASK);
    assert.equal(decoded.action.value, MASK);
    assert.equal(decoded.traceId, "TRACE_OK");

    assert.deepEqual(redactStructuredValue(result), result);
  });

  test("组合 / 多种键名和转义层级的确定性回归矩阵", () => {
    const names = [
      "password",
      "passwd",
      "access_token",
      "client_secret_v2",
      "credential",
      "privateKey",
      "session_id",
    ];

    const delimiters = [
      '"',
      "'",
      '\\"',
      "\\'",
      '\\\\\\"',
    ];

    let index = 0;

    for (const name of names) {
      for (const keyQuote of delimiters) {
        for (const valueQuote of delimiters) {
          const sentinel = `MATRIX_CANARY_${index}_END`;

          const input =
            "log " +
            keyQuote +
            name +
            keyQuote +
            ": " +
            valueQuote +
            sentinel +
            valueQuote +
            " traceId=TRACE_OK";

          const result = redactSensitiveText(input);

          assertNoLeak(result, [sentinel]);
          assertKept(result, [MASK, TRACE]);
          assert.equal(redactSensitiveText(result), result);

          assertCap(input, 12, [sentinel]);
          assertCap(input, 24, [sentinel]);
          assertCap(input, 64, [sentinel]);

          index += 1;
        }
      }
    }

    assert.equal(index, names.length * delimiters.length ** 2);
  });

  console.log(`PASS ${passed} / FAIL ${failed}`);

  if (failed > 0) {
    process.exitCode = 1;
  }
})();
