import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createApp } from "./app.js";
import { createAdvisor } from "./advisor.js";
import { openExperienceStore } from "./experience-store.js";
import { createSimulation, LIMITS } from "./simulator.js";

function extractCookiePair(setCookie) {
  assert.ok(setCookie, "登录响应应包含 Set-Cookie 头");
  return setCookie.split(";")[0];
}

async function loginAsAdmin(origin, basePath = "", extraHeaders = {}) {
  const res = await fetch(`${origin}${basePath}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...extraHeaders },
    body: JSON.stringify({ username: "admin", password: "admin123" }),
  });
  assert.equal(res.status, 200, "默认管理员账号应登录成功");
  const setCookie = res.headers.get("set-cookie") ?? "";
  const cookie = extractCookiePair(setCookie);
  const body = await res.json();
  const authedFetch = (url, init = {}) => fetch(url, {
    ...init,
    headers: { Cookie: cookie, ...(init.headers ?? {}) },
  });
  return { cookie, setCookie, body, authedFetch };
}

function createTestServer(t) {
  const dir = mkdtempSync(join(tmpdir(), "wwtp-routes-test-"));
  const instance = createApp({
    managementFile: join(dir, "management.json"),
    operationsFile: join(dir, "operations.json"),
    adviceFile: join(dir, "advices.json"),
    experienceFile: join(dir, "experiences.json"),
    autoStart: false,
    random: () => 0.5,
  });
  const server = instance.app.listen(0, "127.0.0.1");
  t.after(() => {
    instance.close();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return new Promise((resolve, reject) => {
    server.once("listening", () => {
      const { port } = server.address();
      resolve({ baseUrl: `http://127.0.0.1:${port}`, instance });
    });
    server.once("error", reject);
  });
}

test("DO 瞬时跳变持续标为可疑、输出排查建议并阻止调节，多故障保持高严重度优先", () => {
  const sim = createSimulation(LIMITS, { random: () => 0.5 });
  const advisor = createAdvisor(sim);
  const history = [];
  const measured = [];
  const step = () => {
    sim.tick();
    history.push({ ...sim.snapshot(), measuredDo: sim.state.measured.do });
    measured.push({ tick: sim.state.tick, do: sim.state.measured.do });
    advisor.evaluate(history, measured);
  };

  for (let i = 0; i < 20; i++) step();
  const baselineDo = sim.state.bio.do;

  sim.injectFault("doSpike", true);
  step();
  assert.ok(sim.state.measured.do > baselineDo + 1.0, "开启跳变后首 tick 应立即出现跳变尖峰");
  assert.equal(sim.state.measured.doQuality, "suspect");
  assert.equal(sim.state.measured.doFaultType, "spike");
  const inspect = advisor.activeAdvices.find((a) => a.kind === "inspect-sensor");
  assert.ok(inspect);
  assert.match(inspect.reasons[0].value, /瞬时跳变/);

  // 连续推进多个 tick，排查建议不会在下一秒被误撤销
  for (let i = 0; i < 5; i++) step();
  assert.equal(sim.state.measured.doQuality, "suspect");
  assert.equal(sim.state.measured.doFaultType, "spike");
  assert.equal(advisor.activeAdvices.find((a) => a.kind === "inspect-sensor")?.id, inspect.id);

  // 叠加卡死故障时保持 bad/stuck，不被低优先级的 spike 降级覆盖
  sim.injectFault("doStuck", true);
  for (let i = 0; i < 12; i++) {
    step();
    assert.equal(sim.state.measured.doQuality, "bad");
    assert.equal(sim.state.measured.doFaultType, "stuck");
  }

  // 全部解除后恢复正常，排查建议自动失效
  sim.injectFault("doStuck", false);
  sim.injectFault("doSpike", false);
  step();
  assert.equal(sim.state.measured.doQuality, "good");
  assert.equal(advisor.activeAdvices.find((a) => a.kind === "inspect-sensor"), undefined);
});

test("DO 目标已达上限但好氧区 DO 仍持续偏低时输出核查建议而非静默", () => {
  const sim = createSimulation(LIMITS, { random: () => 0.5 });
  const advisor = createAdvisor(sim);
  sim.state.bio.doSetpoint = LIMITS.doSetpointMax;
  sim.state.bio.do = 2.0;
  sim.state.measured.do = 2.0;
  advisor.evaluate([], Array.from({ length: 10 }, () => ({ do: 2.0 })));
  const capAdvice = advisor.activeAdvices.find((a) => a.kind === "inspect-setpoint-cap");
  assert.ok(capAdvice);
  assert.equal(capAdvice.action, null);
  assert.match(capAdvice.title, /上限/);
});

test("DO 瞬时偏低但未满 10 分钟均值窗口以及冷却期内应返回明确的监测状态说明", () => {
  const sim = createSimulation(LIMITS, { random: () => 0.5 });
  const advisor = createAdvisor(sim);
  // 瞬时 DO 跌破 -0.35，但近 10 分钟均值仍高于阈值 → 趋势确认中
  sim.state.measured.do = 1.1;
  const mixed = [...Array.from({ length: 8 }, () => ({ do: 2.0 })), { do: 1.3 }, { do: 1.1 }];
  const confirming = advisor.monitorStatus([], mixed);
  assert.equal(confirming.level, "warning");
  assert.match(confirming.title, /10 分钟趋势/);

  // 触发上调建议后主动忽略 → 提示冷却中及剩余仿真分钟
  const allLow = Array.from({ length: 10 }, () => ({ do: 1.1 }));
  advisor.evaluate([], allLow);
  const advice = advisor.activeAdvices.find((a) => a.kind === "raise");
  assert.ok(advice);
  assert.ok(advisor.ignore(advice.id).ok);
  const cooling = advisor.monitorStatus([], allLow);
  assert.equal(cooling.level, "warning");
  assert.match(cooling.title, /冷却中/);
});

test("服务端登录鉴权拦截未登录业务请求，登录签发 HttpOnly 会话、记录操作人且退出后立即失效", async (t) => {
  const { baseUrl } = await createTestServer(t);

  // 健康检查与当前登录态查询无需鉴权
  assert.equal((await fetch(`${baseUrl}/api/health`)).status, 200);
  const meBefore = await fetch(`${baseUrl}/api/auth/me`);
  assert.equal(meBefore.status, 200);
  assert.equal(meBefore.headers.get("cache-control"), "no-store");
  assert.deepEqual(await meBefore.json(), { authenticated: false, user: null });

  // 业务接口与 SSE 未登录一律返回 401
  for (const path of ["/api/state", "/api/admin", "/api/operations", "/api/knowledge/KB-AER-001", "/api/events"]) {
    const res = await fetch(`${baseUrl}${path}`);
    assert.equal(res.status, 401, `未登录访问 ${path} 应返回 401`);
  }

  // 空参数返回 400，错误密码返回 401
  const emptyRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "", password: "" }),
  });
  assert.equal(emptyRes.status, 400);

  const badRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: "wrong" }),
  });
  assert.equal(badRes.status, 401);

  // HTTPS 反向代理下自动附加 Secure 标志
  const httpsLogin = await loginAsAdmin(baseUrl, "", { "X-Forwarded-Proto": "https" });
  assert.match(httpsLogin.setCookie, /HttpOnly/i);
  assert.match(httpsLogin.setCookie, /SameSite=Lax/i);
  assert.match(httpsLogin.setCookie, /Path=\//i);
  assert.match(httpsLogin.setCookie, /Secure/i);

  // 明文 HTTP 本地/内网登录不强加 Secure，便于本地与内网容器访问
  const { cookie, setCookie, body, authedFetch } = await loginAsAdmin(baseUrl);
  assert.equal(body.user.username, "admin");
  assert.match(setCookie, /HttpOnly/i);
  assert.doesNotMatch(setCookie, /;\s*Secure\b/i);

  const meAfter = await authedFetch(`${baseUrl}/api/auth/me`);
  assert.deepEqual(await meAfter.json(), {
    authenticated: true,
    user: { username: "admin", role: "系统管理员" },
  });

  // 登录后执行调节自动记录操作人 admin
  const preset = await (await authedFetch(`${baseUrl}/api/preset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preset: "shock" }),
  })).json();
  const raise = preset.snapshot.activeAdvices.find((a) => a.kind === "raise" && !a.blocked);
  assert.ok(raise);
  const exec = await (await authedFetch(`${baseUrl}/api/advice/${raise.id}/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operatorNote: "权限测试确认" }),
  })).json();
  assert.equal(exec.ok, true);
  assert.equal(exec.operation.operator, "admin");

  // 退出登录后清除 Cookie 并立即失效旧会话
  const logoutRes = await authedFetch(`${baseUrl}/api/auth/logout`, { method: "POST" });
  assert.equal(logoutRes.status, 200);
  assert.match(logoutRes.headers.get("set-cookie") ?? "", /Max-Age=0/i);

  const afterLogout = await fetch(`${baseUrl}/api/state`, { headers: { Cookie: cookie } });
  assert.equal(afterLogout.status, 401, "退出登录后复用旧 Cookie 应返回 401");
});

test("HTTP 路由包含完整 CORS 头、防护空请求体、精简 state 负载且复位预热 120 tick", async (t) => {
  const { baseUrl } = await createTestServer(t);
  const { authedFetch } = await loginAsAdmin(baseUrl);

  for (const path of ["/api/admin", "/api/knowledge/KB-AER-001", "/api/state"]) {
    const res = await authedFetch(`${baseUrl}${path}`, { headers: { Origin: "http://example.com" } });
    assert.equal(res.status, 200, `${path} 应返回 200`);
    assert.equal(res.headers.get("access-control-allow-origin"), "*", `${path} 应包含 CORS 响应头`);
  }

  const stateRes = await authedFetch(`${baseUrl}/api/state`);
  const payload = await stateRes.json();
  assert.equal(payload.history.length, 120);
  assert.equal("advices" in payload, false, "/api/state 不再下发未使用的 advices 列表");
  assert.equal("operations" in payload, false, "/api/state 不再下发未使用的 operations 列表");

  // 空请求体返回 400 而非 500
  for (const path of ["/api/scenario", "/api/fault"]) {
    const res = await authedFetch(`${baseUrl}${path}`, { method: "POST" });
    assert.equal(res.status, 400, `${path} 空请求体应返回 400`);
  }

  // 通过路由注入 doSpike 时应同步推进一步并返回最新 snapshot，无需等待定时器
  const faultRes = await authedFetch(`${baseUrl}/api/fault`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "doSpike", enabled: true }),
  });
  assert.equal(faultRes.status, 200);
  const faultBody = await faultRes.json();
  assert.equal(faultBody.snapshot.state.measured.doQuality, "suspect");
  assert.equal(faultBody.snapshot.activeAdvices[0]?.kind, "inspect-sensor");

  // 复位后同样预热 120 tick 并在响应中直接返回最新 snapshot
  const resetRes = await authedFetch(`${baseUrl}/api/reset`, { method: "POST" });
  assert.equal(resetRes.status, 200);
  const resetBody = await resetRes.json();
  assert.equal(resetBody.snapshot.history.length, 120);
  assert.equal(resetBody.snapshot.state.fault.doSpike, false);
});

test("MBR 膜通量随进水流量联动变化，且演示节奏控制、快捷剧本、执行标记与效益对比均可用", async (t) => {
  const { baseUrl } = await createTestServer(t);
  const { authedFetch } = await loginAsAdmin(baseUrl);

  // 1. 膜通量随暴雨/夜间水量联动
  await authedFetch(`${baseUrl}/api/scenario`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: "storm", enabled: true }),
  });
  const stormFf = await (await authedFetch(`${baseUrl}/api/sim/fast-forward`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ minutes: 15 }),
  })).json();
  const stormFlux = stormFf.snapshot.state.membrane.flux;
  assert.ok(stormFlux > 17, `暴雨时膜通量应明显抬升，当前 ${stormFlux}`);

  // 2. 暂停与恢复
  const pauseRes = await (await authedFetch(`${baseUrl}/api/sim/pause`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paused: true }),
  })).json();
  assert.equal(pauseRes.paused, true);
  assert.equal(pauseRes.snapshot.timing.paused, true);

  // 3. 快捷演示剧本 + 执行标记 + 快进触发自动复评
  const shockPreset = await (await authedFetch(`${baseUrl}/api/preset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preset: "shock" }),
  })).json();
  assert.equal(shockPreset.snapshot.activePreset, "shock");
  const raiseAdvice = shockPreset.snapshot.activeAdvices.find((a) => a.kind === "raise" && !a.blocked);
  assert.ok(raiseAdvice, "冲击剧本应直接就绪可执行的 DO 上调建议");

  const execRes = await (await authedFetch(`${baseUrl}/api/advice/${raiseAdvice.id}/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operatorNote: "演示确认" }),
  })).json();
  assert.equal(execRes.ok, true);
  assert.ok(execRes.snapshot, "执行建议响应应直接返回最新 snapshot");
  assert.equal(execRes.snapshot.state.bio.doSetpoint, raiseAdvice.action.to);

  const afterExec = await (await authedFetch(`${baseUrl}/api/sim/fast-forward`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ minutes: 30 }),
  })).json();
  assert.equal(afterExec.snapshot.markers.length, 1);
  assert.equal(afterExec.snapshot.markers[0].to, raiseAdvice.action.to);
  const ops = await (await authedFetch(`${baseUrl}/api/operations`)).json();
  assert.ok(ops.operations[0].after, "快进 30 仿真分钟后应自动完成复评");

  // 4. 夜间节能与异常防误调剧本
  const nightPreset = await (await authedFetch(`${baseUrl}/api/preset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preset: "night" }),
  })).json();
  assert.ok(nightPreset.snapshot.activeAdvices.some((a) => a.kind === "lower" && !a.blocked));

  const faultPreset = await (await authedFetch(`${baseUrl}/api/preset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preset: "fault" }),
  })).json();
  assert.ok(faultPreset.snapshot.activeAdvices.length >= 2, "异常剧本应并发多条排查建议");
  assert.ok(faultPreset.snapshot.activeAdvices.some((a) => a.kind === "inspect-sensor"));
  assert.ok(faultPreset.snapshot.activeAdvices.some((a) => a.kind === "inspect-airflow"));
  assert.ok(faultPreset.snapshot.activeAdvices.every((a) => a.type !== "adjust"), "仪表异常期间不应存在调节建议");

  // 5. 同随机种子效益对比接口（缓存命中 + 规则变更自动失效 + 不串改主建议编号）
  const beforeCompareId = faultPreset.snapshot.activeAdvices[0].id;
  const compare = await (await authedFetch(`${baseUrl}/api/compare`)).json();
  assert.equal(compare.scenarios.length, 2);
  const nightCmp = compare.scenarios.find((s) => s.key === "night");
  assert.ok(nightCmp.delta.kwh < 0, "夜间低负荷场景 AI 辅助应实现节能");

  // 忽略一条排查建议也应直接返回最新 snapshot，且不会触发 adviceSeq 跳号
  const ignoreRes = await (await authedFetch(`${baseUrl}/api/advice/${beforeCompareId}/ignore`, { method: "POST" })).json();
  assert.equal(ignoreRes.ok, true);
  assert.ok(ignoreRes.snapshot, "忽略建议响应应直接返回最新 snapshot");
  assert.equal(ignoreRes.snapshot.activeAdvices.some((a) => a.id === beforeCompareId), false);

  const compareCached = await (await authedFetch(`${baseUrl}/api/compare`)).json();
  assert.deepEqual(compareCached, compare);

  // 修改后台氨氮内控值后，/api/compare 缓存应自动刷新且返回出水总氮峰值对比
  assert.equal(typeof compare.tnInternalLimit, "number");
  assert.equal(typeof nightCmp.fixed.maxTn, "number");
  assert.equal(typeof nightCmp.assisted.maxTn, "number");
  assert.ok(nightCmp.delta.maxTn < 0, "夜间控氧节能应同时降低出水总氮峰值");

  const nextLimits = { ...faultPreset.snapshot.limits, nh4InternalLimit: 0.8, changeReason: "收紧氨氮内控验证版本升级" };
  const putLimits = await authedFetch(`${baseUrl}/api/admin/limits`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(nextLimits),
  });
  assert.equal(putLimits.status, 200);
  const putBody = await putLimits.json();
  assert.equal(putBody.ruleMeta.version, "v1.1");
  assert.equal(putBody.ruleMeta.updatedBy, "admin");
  assert.equal(putBody.ruleMeta.reason, "收紧氨氮内控验证版本升级");
  assert.equal(putBody.ruleHistory.length, 1);

  const compareUpdated = await (await authedFetch(`${baseUrl}/api/compare`)).json();
  assert.equal(compareUpdated.nh4InternalLimit, 0.8);
});

test("多参数耦合规则覆盖负荷分级提曝气、过曝气总氮控氧与冬季低温保护联锁", () => {
  // 1. 组合一：DO × 真实氨氮总负荷 × 出水氨氮（高负荷启用应急步长 0.3，低负荷须满足氨氮总负荷上限）
  const sim1 = createSimulation(LIMITS, { random: () => 0.5 });
  const adv1 = createAdvisor(sim1, { getRuleVersion: () => "v1.2" });
  sim1.state.influent.flow = 1000;
  sim1.state.influent.nh4 = 35; // 35 kg/h >= 30
  sim1.state.bio.do = 1.2;
  sim1.state.measured.do = 1.2;
  adv1.evaluate([], Array.from({ length: 10 }, () => ({ do: 1.2 })));
  const urgentRaise = adv1.activeAdvices.find((a) => a.kind === "raise");
  assert.equal(urgentRaise?.ruleCode, "R-AER-01B");
  assert.equal(urgentRaise?.ruleVersion, "v1.2");
  assert.equal(urgentRaise?.action.to, 2.3);
  assert.ok(Array.isArray(urgentRaise?.checks) && urgentRaise.checks.length >= 3);

  // 低流量但进水氨氮浓度极高（总负荷 24 > 18 kg/h），不应误触发节能下调
  const simLoadGuard = createSimulation(LIMITS, { random: () => 0.5 });
  const advLoadGuard = createAdvisor(simLoadGuard);
  simLoadGuard.state.influent.flow = 600;
  simLoadGuard.state.influent.nh4 = 40; // 24 kg/h > 18
  simLoadGuard.state.effluent.nh4 = 0.25;
  simLoadGuard.state.effluent.tn = 11.2;
  simLoadGuard.state.bio.do = 3.0;
  simLoadGuard.state.measured.do = 3.0;
  advLoadGuard.evaluate([], Array.from({ length: 15 }, () => ({ do: 3.0 })));
  assert.equal(advLoadGuard.activeAdvices.find((a) => a.kind === "lower"), undefined);

  // 2. 组合二：DO × 出水总氮 × 出水氨氮（非夜间低负荷下过曝气推高总氮也能触发 R-AER-03 控氧）
  const sim2 = createSimulation(LIMITS, { random: () => 0.5 });
  const adv2 = createAdvisor(sim2);
  sim2.state.influent.flow = 950;
  sim2.state.influent.nh4 = 25;
  sim2.state.effluent.nh4 = 0.3;
  sim2.state.effluent.tn = 12.9; // > 12.5 内控
  sim2.state.bio.do = 2.7;
  sim2.state.measured.do = 2.7;
  adv2.evaluate([], Array.from({ length: 15 }, () => ({ do: 2.7 })));
  const tnLower = adv2.activeAdvices.find((a) => a.kind === "lower");
  assert.equal(tnLower?.ruleCode, "R-AER-03");
  assert.equal(tnLower?.action.to, 1.8);
  assert.ok(adv2.execute(tnLower.id).ok);

  // 3. 组合三：水温 × DO × 出水氨氮（冬季低温阻止把 DO 降到 2.0 以下，且低温 DO 正常氨氮高时给 R-AER-04）
  const sim3 = createSimulation(LIMITS, { random: () => 0.5 });
  const adv3 = createAdvisor(sim3);
  sim3.setScenario("winter", true);
  sim3.setScenario("night", true);
  sim3.state.influent.temp = 12;
  sim3.state.influent.flow = 560;
  sim3.state.influent.nh4 = 20;
  sim3.state.effluent.nh4 = 0.25;
  sim3.state.bio.do = 3.0;
  sim3.state.measured.do = 3.0;
  adv3.evaluate([], Array.from({ length: 15 }, () => ({ do: 3.0 })));
  assert.equal(adv3.activeAdvices.find((a) => a.kind === "lower"), undefined, "低温保护下不应把 DO 目标压低到 2.0 以下");
  const status = adv3.monitorStatus([], Array.from({ length: 15 }, () => ({ do: 3.0 })));
  assert.match(status.title, /低温保护/);

  sim3.state.bio.do = 2.0;
  sim3.state.measured.do = 2.0;
  sim3.state.effluent.nh4 = 1.25;
  adv3.evaluate([], [{ do: 2.0 }]);
  const lowTempInspect = adv3.activeAdvices.find((a) => a.kind === "inspect-nh4");
  assert.equal(lowTempInspect?.ruleCode, "R-AER-04");
  assert.match(lowTempInspect?.title ?? "", /低温/);
});

test("配置 staticDir 时可托管前端静态页、启用 Gzip 与缓存头并保持 /api 404 隔离", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wwtp-static-test-"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  const largeJs = Array.from({ length: 8000 }, (_, i) => `export const v${i} = "payload-${i}-abcdef0123456789";`).join("\n");
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>WWTP</title>");
  writeFileSync(join(dir, "assets", "app-abc123.js"), largeJs);
  const instance = createApp({
    managementFile: join(dir, "management.json"),
    operationsFile: join(dir, "operations.json"),
    adviceFile: join(dir, "advices.json"),
    experienceFile: join(dir, "experiences.json"),
    staticDir: dir,
    autoStart: false,
  });
  const server = instance.app.listen(0, "127.0.0.1");
  t.after(() => {
    instance.close();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((res, rej) => {
    server.once("listening", res);
    server.once("error", rej);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const { authedFetch } = await loginAsAdmin(baseUrl);

  const home = await fetch(`${baseUrl}/`);
  assert.equal(home.status, 200);
  assert.equal(home.headers.get("cache-control"), "no-cache");
  assert.match(await home.text(), /<title>WWTP<\/title>/);

  // History 路由直达子页面（含 /login 与 /admin）应回落到 index.html，而缺失静态资源与未知 API 仍返回 404
  for (const spaPath of ["/login", "/admin"]) {
    const page = await fetch(`${baseUrl}${spaPath}`);
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("cache-control"), "no-cache");
    assert.match(await page.text(), /<title>WWTP<\/title>/);
  }

  const missingAsset = await fetch(`${baseUrl}/assets/missing.js`);
  assert.equal(missingAsset.status, 404);

  const asset = await fetch(`${baseUrl}/assets/app-abc123.js`, { headers: { "Accept-Encoding": "gzip" } });
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get("content-encoding"), "gzip");
  assert.match(asset.headers.get("cache-control") ?? "", /immutable/);
  const assetText = await asset.text();
  assert.equal(assetText.length, largeJs.length, "超过高水位线的大静态 JS 文件经 Gzip 流式传输后应完整无截断");
  assert.equal(assetText, largeJs);

  const stateRes = await authedFetch(`${baseUrl}/api/state`, { headers: { "Accept-Encoding": "gzip" } });
  assert.equal(stateRes.status, 200);
  assert.equal(stateRes.headers.get("content-encoding"), "gzip");
  const stateJson = await stateRes.json();
  assert.equal(stateJson.history.length, 120);

  const missingApi = await authedFetch(`${baseUrl}/api/not-found`);
  assert.equal(missingApi.status, 404);
});

test("SSE /api/events 首连推送全量快照、后续推送轻量增量且关闭代理缓冲与 Gzip", async (t) => {
  const { baseUrl } = await createTestServer(t);
  const { authedFetch } = await loginAsAdmin(baseUrl);
  const controller = new AbortController();
  t.after(() => controller.abort());

  const res = await authedFetch(`${baseUrl}/api/events`, {
    headers: { Accept: "text/event-stream", "Accept-Encoding": "gzip" },
    signal: controller.signal,
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type") ?? "", /^text\/event-stream/);
  assert.equal(res.headers.get("x-accel-buffering"), "no");
  assert.equal(res.headers.get("content-encoding"), null, "SSE 流不应被 Gzip 缓冲");

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  async function nextEvent() {
    while (!buffer.includes("\n\n")) {
      const { value, done } = await reader.read();
      if (done) throw new Error("SSE stream closed prematurely");
      buffer += decoder.decode(value, { stream: true });
    }
    const splitAt = buffer.indexOf("\n\n");
    const raw = buffer.slice(0, splitAt);
    buffer = buffer.slice(splitAt + 2);
    const event = /^event:\s*(.+)$/m.exec(raw)?.[1];
    const data = JSON.parse(/^data:\s*(.+)$/m.exec(raw)?.[1] ?? "null");
    return { event, data };
  }

  const first = await nextEvent();
  assert.equal(first.event, "snapshot");
  assert.equal(first.data.history.length, 120);
  assert.ok(Array.isArray(first.data.terms));

  // 触发故障后应推送轻量增量事件（不含全量 history 与 terms）
  const faultRes = await authedFetch(`${baseUrl}/api/fault`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "doOffline", enabled: true }),
  });
  assert.equal(faultRes.status, 200);

  const delta = await nextEvent();
  assert.equal(delta.event, "update");
  assert.equal(delta.data.state.fault.doOffline, true);
  assert.ok(delta.data.latestPoint);
  assert.equal("history" in delta.data, false);
  assert.equal("terms" in delta.data, false);
  controller.abort();
});

test("配置 basePath（如 /shuiwu）时前后端路径、History 路由、登录 Cookie 作用域、静态资源改写与健康检查均正常工作", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "wwtp-basepath-test-"));
  mkdirSync(join(dir, "assets"), { recursive: true });
  const jsBody = Array.from({ length: 4000 }, (_, i) => `export const k${i} = ${i};`).join("\n");
  writeFileSync(
    join(dir, "index.html"),
    '<!doctype html><html><head><title>WWTP</title><script type="module" src="./assets/index-test.js"></script><link rel="stylesheet" href="./assets/index-test.css"></head><body><div id="root"></div></body></html>',
  );
  writeFileSync(join(dir, "assets", "index-test.js"), jsBody);
  writeFileSync(join(dir, "assets", "index-test.css"), "body{margin:0}");

  const instance = createApp({
    managementFile: join(dir, "management.json"),
    operationsFile: join(dir, "operations.json"),
    adviceFile: join(dir, "advices.json"),
    experienceFile: join(dir, "experiences.json"),
    staticDir: dir,
    basePath: "/shuiwu/",
    autoStart: false,
  });
  const server = instance.app.listen(0, "127.0.0.1");
  t.after(() => {
    instance.close();
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((res, rej) => {
    server.once("listening", res);
    server.once("error", rej);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;

  // 不带尾斜杠与带尾斜杠及 History 子路由（含 /login）均返回改写后的 index.html
  for (const route of ["/shuiwu", "/shuiwu/", "/shuiwu/login", "/shuiwu/admin", "/shuiwu/admin/"]) {
    const res = await fetch(`${origin}${route}`);
    assert.equal(res.status, 200, `${route} 应返回 200`);
    assert.equal(res.headers.get("cache-control"), "no-cache");
    const html = await res.text();
    assert.match(html, /window\.__WWTP_BASE_PATH__="\/shuiwu"/);
    assert.match(html, /src="\/shuiwu\/assets\/index-test\.js"/);
    assert.match(html, /href="\/shuiwu\/assets\/index-test\.css"/);
  }

  // 静态资源经 Gzip 正常完整返回
  const asset = await fetch(`${origin}/shuiwu/assets/index-test.js`, { headers: { "Accept-Encoding": "gzip" } });
  assert.equal(asset.status, 200);
  assert.equal(asset.headers.get("content-encoding"), "gzip");
  assert.equal(await asset.text(), jsBody);

  // 未登录访问带前缀业务 API 返回 401，登录后 Cookie Path 正确限定在 /shuiwu
  assert.equal((await fetch(`${origin}/shuiwu/api/state`)).status, 401);
  const { setCookie, authedFetch } = await loginAsAdmin(origin, "/shuiwu");
  assert.match(setCookie, /Path=\/shuiwu/i);

  // 业务 API 与 SSE 均挂载在 /shuiwu/api/* 下
  const stateRes = await authedFetch(`${origin}/shuiwu/api/state`);
  assert.equal(stateRes.status, 200);
  assert.equal((await stateRes.json()).history.length, 120);

  const adminRes = await authedFetch(`${origin}/shuiwu/api/admin`);
  assert.equal(adminRes.status, 200);

  const sseController = new AbortController();
  t.after(() => sseController.abort());
  const sseRes = await authedFetch(`${origin}/shuiwu/api/events`, {
    headers: { Accept: "text/event-stream" },
    signal: sseController.signal,
  });
  assert.equal(sseRes.status, 200);
  assert.match(sseRes.headers.get("content-type") ?? "", /^text\/event-stream/);
  sseController.abort();

  // 容器探活根 /api/health 与带前缀 /shuiwu/api/health 均可访问
  assert.equal((await fetch(`${origin}/api/health`)).status, 200);
  assert.equal((await fetch(`${origin}/shuiwu/api/health`)).status, 200);

  // 根路径重定向到 /shuiwu，未加前缀的业务 API 与缺失资源保持 404
  const rootRes = await fetch(`${origin}/`, { redirect: "manual" });
  assert.equal(rootRes.status, 302);
  assert.equal(rootRes.headers.get("location"), "/shuiwu");
  assert.equal((await authedFetch(`${origin}/api/state`)).status, 404);
  assert.equal((await fetch(`${origin}/shuiwu/assets/missing.js`)).status, 404);
  assert.equal((await authedFetch(`${origin}/shuiwu/api/not-found`)).status, 404);
});

test("经验案例库预置 2 条典型案例，仅允许人工确认有效的已复评操作沉淀并在相似工况自动匹配反哺", async (t) => {
  const { baseUrl } = await createTestServer(t);
  const { authedFetch } = await loginAsAdmin(baseUrl);

  // 1. 初始预置 2 条案例（夜间低负荷与过曝气控总氮），夜间剧本立即可匹配到 EXP-001
  const initialList = await (await authedFetch(`${baseUrl}/api/experiences`)).json();
  assert.equal(initialList.experiences.length, 2);
  assert.deepEqual(initialList.experiences.map((e) => e.id), ["EXP-001", "EXP-002"]);

  const night = await (await authedFetch(`${baseUrl}/api/preset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preset: "night" }),
  })).json();
  const lowerAdvice = night.snapshot.activeAdvices.find((a) => a.kind === "lower");
  assert.ok(lowerAdvice?.matchedExperiences?.some((m) => m.id === "EXP-001" && m.similarity >= 70));

  // 2. 冲击工况执行调节：未复评前拦截沉淀，复评后未评定有效仍拦截沉淀
  const shock1 = await (await authedFetch(`${baseUrl}/api/preset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preset: "shock" }),
  })).json();
  const raise1 = shock1.snapshot.activeAdvices.find((a) => a.kind === "raise" && !a.blocked);
  assert.ok(raise1);
  assert.equal(raise1.matchedExperiences.length, 0, "冲击工况预置留白，初始尚无对应成功经验");

  const exec = await (await authedFetch(`${baseUrl}/api/advice/${raise1.id}/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operatorNote: "高氨氮冲击按建议加氧" }),
  })).json();
  const opId = exec.operation.id;

  // 未复评禁止沉淀
  const beforeReview = await authedFetch(`${baseUrl}/api/experiences`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operationId: opId }),
  });
  assert.equal(beforeReview.status, 400);

  // 快进 30 分钟完成复评，但尚未人工确认有效，依然禁止沉淀
  await authedFetch(`${baseUrl}/api/sim/fast-forward`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ minutes: 30 }),
  });
  const beforeConfirm = await authedFetch(`${baseUrl}/api/experiences`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operationId: opId }),
  });
  assert.equal(beforeConfirm.status, 400);

  // 人工标记为“有效”后，允许沉淀并记录确认人 admin，且拒绝重复沉淀
  const fbRes = await authedFetch(`${baseUrl}/api/operations/${opId}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operatorNote: "现场核对无误", evaluation: "DO 及时回升，有效抑制峰值", effective: true }),
  });
  assert.equal(fbRes.status, 200);

  const createRes = await authedFetch(`${baseUrl}/api/experiences`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      operationId: opId,
      title: "强氨氮冲击应急提曝气（2.0→2.3）",
      summary: "进水氨氮负荷突破 35 kg/h 时及时启用 0.3 步长提氧，30 分钟复评有效。",
      tags: ["进水氨氮冲击"],
    }),
  });
  assert.equal(createRes.status, 201);
  const { experience } = await createRes.json();
  assert.equal(experience.id, "EXP-003");
  assert.equal(experience.confirmedBy, "admin");
  assert.equal(experience.operationId, opId);

  // 重复沉淀返回 409，且操作记录已回链 experienceId；已沉淀操作禁止改判有效性但仍允许补充备注与评价
  const dupRes = await authedFetch(`${baseUrl}/api/experiences`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operationId: opId }),
  });
  assert.equal(dupRes.status, 409);
  const opsAfter = await (await authedFetch(`${baseUrl}/api/operations`)).json();
  assert.equal(opsAfter.operations[0].experienceId, "EXP-003");

  const downgradeFalse = await authedFetch(`${baseUrl}/api/operations/${opId}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operatorNote: "试图改判", evaluation: "改判无效", effective: false }),
  });
  assert.equal(downgradeFalse.status, 409, "已沉淀操作禁止将有效性改判为无效");

  const downgradeNull = await authedFetch(`${baseUrl}/api/operations/${opId}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operatorNote: "试图清空", evaluation: "", effective: null }),
  });
  assert.equal(downgradeNull.status, 409, "已沉淀操作禁止将有效性清空为未判断");

  const noteUpdateWhileLinked = await authedFetch(`${baseUrl}/api/operations/${opId}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operatorNote: "补充后续巡检记录", evaluation: "后续运行持续稳定", effective: true }),
  });
  assert.equal(noteUpdateWhileLinked.status, 200, "已沉淀操作仍允许补充人工备注与评价");
  assert.equal((await noteUpdateWhileLinked.json()).operation.feedback.effective, true);

  // 3. 再次触发同类冲击工况，系统自动匹配到刚刚人工沉淀的 EXP-003
  const shock2 = await (await authedFetch(`${baseUrl}/api/preset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ preset: "shock" }),
  })).json();
  const raise2 = shock2.snapshot.activeAdvices.find((a) => a.kind === "raise" && !a.blocked);
  assert.ok(raise2?.matchedExperiences?.some((m) => m.id === "EXP-003" && m.similarity >= 75));

  // 启用参考期间禁止直接编辑内容或删除（均返回 409）
  const editWhileEnabled = await authedFetch(`${baseUrl}/api/experiences/EXP-003`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ summary: "启用中试图直接改" }),
  });
  assert.equal(editWhileEnabled.status, 409);

  const delWhileEnabled = await authedFetch(`${baseUrl}/api/experiences/EXP-003`, { method: "DELETE" });
  assert.equal(delWhileEnabled.status, 409);

  // 停用参考后不再参与匹配，此时允许编辑和删除
  const disableRes = await authedFetch(`${baseUrl}/api/experiences/EXP-003`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: false }),
  });
  assert.equal(disableRes.status, 200);
  const stateDisabled = await (await authedFetch(`${baseUrl}/api/state`)).json();
  assert.equal(stateDisabled.activeAdvices.find((a) => a.kind === "raise")?.matchedExperiences.length, 0);

  const editAfterDisable = await authedFetch(`${baseUrl}/api/experiences/EXP-003`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ summary: "停用后修订的经验心得" }),
  });
  assert.equal(editAfterDisable.status, 200);
  assert.equal((await editAfterDisable.json()).experience.summary, "停用后修订的经验心得");

  const delRes = await authedFetch(`${baseUrl}/api/experiences/EXP-003`, { method: "DELETE" });
  assert.equal(delRes.status, 200);
  const finalList = await (await authedFetch(`${baseUrl}/api/experiences`)).json();
  assert.equal(finalList.experiences.length, 2);

  // 删除对应经验案例后，原操作记录恢复允许修改有效性判定
  const unlockRes = await authedFetch(`${baseUrl}/api/operations/${opId}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operatorNote: "复核调整", evaluation: "撤回经验后重判", effective: false }),
  });
  assert.equal(unlockRes.status, 200);
  assert.equal((await unlockRes.json()).operation.feedback.effective, false);
});

test("经验案例摘要差值与展示表保留精度严格一致，且登录限流表受内存上限保护", async (t) => {
  // 1. 验证 1.614 -> 1.686 边界舍入（表格 1.61 -> 1.69 = +0.08，摘要必须同步显示 +0.08 而非 +0.07）
  const dir = mkdtempSync(join(tmpdir(), "wwtp-exp-round-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = openExperienceStore(join(dir, "experiences.json"));
  const exp = store.precipitateFromOperation({
    id: "OP-ROUND-1",
    title: "进水冲击提曝气",
    ruleCode: "R-AER-01B",
    action: { param: "doSetpoint", from: 2.0, to: 2.3 },
    before: { tick: 100, flow: 1000, infNh4: 35, temp: 25, do: 1.614, doSetpoint: 2.0, airflow: 1100.4, effNh4: 0.45, effTn: 11.4, power: 55.04 },
    after: { tick: 130, do: 1.686, doSetpoint: 2.3, airflow: 1200.6, effNh4: 0.52, effTn: 11.6, power: 68.16 },
    feedback: { effective: true, evaluation: "精度边界测试" },
    operatorNote: "",
  }, {}, "admin");
  assert.equal(exp.context.do, 1.61);
  assert.equal(exp.outcome.do, 1.69);
  assert.match(exp.outcome.headline, /DO \+0\.08 mg\/L/);
  assert.match(exp.outcome.headline, /风量 \+101 m³\/h/);

  // 2. 验证登录失败限流记录数受 maxFailureTracked 上限约束，不会无限增长
  const instance = createApp({
    managementFile: join(dir, "management.json"),
    operationsFile: join(dir, "operations.json"),
    adviceFile: join(dir, "advices.json"),
    experienceFile: join(dir, "experiences2.json"),
    autoStart: false,
    auth: { maxFailureTracked: 3 },
  });
  const server = instance.app.listen(0, "127.0.0.1");
  t.after(() => {
    instance.close();
    server.close();
  });
  await new Promise((res, rej) => {
    server.once("listening", res);
    server.once("error", rej);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  for (let i = 1; i <= 6; i++) {
    const res = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.0.0.${i}` },
      body: JSON.stringify({ username: "admin", password: "wrong" }),
    });
    assert.equal(res.status, 401);
  }
  assert.ok(instance.auth.stats().failures <= 3, `失败限流表应被限制在 3 条以内，实际 ${instance.auth.stats().failures}`);
});
