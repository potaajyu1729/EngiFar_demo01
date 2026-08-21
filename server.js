// EngiFar チーム技術力チェックの Deno サーバーです。
// Supabase の環境変数がある場合は Supabase REST API を使い、ない場合はメモリ保存で動作します。
const port = Number(Deno.env.get("PORT") ?? 8000);
const publicDir = new URL("./public/", import.meta.url);
const configuredSupabaseUrl = Deno.env.get("SUPABASE_URL")?.trim();
// 誤って Dashboard URL を登録した場合も、プロジェクト ID から API URL に直します。
const dashboardProject = configuredSupabaseUrl?.match(/supabase\.com\/dashboard\/project\/([a-z0-9]+)/i);
const supabaseUrl = (dashboardProject ? `https://${dashboardProject[1]}.supabase.co` : configuredSupabaseUrl)?.replace(/\/$/, "");
// 秘密キーは環境変数からだけ読み込み、ブラウザへは絶対に返しません。
const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const useSupabase = Boolean(supabaseUrl && supabaseKey);
const memoryRooms = new Map();
const domains = ["Web開発", "HTML", "CSS", "JavaScript", "Deno"];

// 問題を増やすときは、id と answer が重複しないようにしてください。
const quizzes = [
  { id: "web-01", domain: "Web開発", title: "HTTP の非同期通信", prompt: "ブラウザから API を呼び出す標準関数は ____ です。", answer: "fetch", options: ["fetch", "send", "request", "load"], hint: "Promise を返す Web API です。" },
  { id: "html-01", domain: "HTML", title: "フォームの送信先", prompt: "<form ____=\"/api/join\"> の空欄に入る属性は？", answer: "action", options: ["action", "target", "method", "route"], hint: "送信先 URL を指定します。" },
  { id: "css-01", domain: "CSS", title: "主軸方向の整列", prompt: ".box { display: flex; ____: center; } の空欄は？", answer: "justify-content", options: ["justify-content", "text-align", "align-items", "place-content"], hint: "Flexbox の主軸を担当します。" },
  { id: "js-01", domain: "JavaScript", title: "配列の変換", prompt: "users の名前だけを配列にする users.____(user => user.name)", answer: "map", options: ["map", "filter", "reduce", "find"], hint: "要素ごとに変換した新しい配列を返します。" },
  { id: "deno-01", domain: "Deno", title: "HTTP サーバー", prompt: "Deno.____({ port: 8000 }, handler) の空欄は？", answer: "serve", options: ["serve", "listen", "start", "connect"], hint: "Deno 標準の HTTP サーバー API です。" },
  { id: "web-02", domain: "Web開発", title: "アクセシブルな画像", prompt: "画像の代替テキストを指定する属性は？", answer: "alt", options: ["alt", "label", "description", "caption"], hint: "img 要素に指定します。" },
  { id: "html-02", domain: "HTML", title: "意味のある見出し", prompt: "ページで最も重要な見出しに使う要素は？", answer: "h1", options: ["h1", "header", "title", "strong"], hint: "見出しのレベル1です。" },
  { id: "css-02", domain: "CSS", title: "レスポンシブ幅", prompt: "画面幅に応じてレイアウトを変える仕組みは？", answer: "media query", options: ["media query", "keyframe", "selector", "variable"], hint: "@ から始まるルールです。" },
  { id: "js-02", domain: "JavaScript", title: "値がないときの代替値", prompt: "env.PORT ____ 8000。null / undefined のときだけ右辺を使う演算子は？", answer: "??", options: ["??", "||", "&&", "?:"], hint: "Nullish coalescing operator と呼びます。" },
  { id: "deno-02", domain: "Deno", title: "権限の指定", prompt: "ネットワークアクセスを許可するフラグは deno run ____ server.js", answer: "--allow-net", options: ["--allow-net", "--net", "--grant-net", "--enable-net"], hint: "Deno の権限フラグです。" },
];

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const readBody = async (request) => { try { return await request.json(); } catch { return {}; } };
const code = () => Math.random().toString(36).slice(2, 6).toUpperCase();
const publicQuiz = ({ answer, ...quiz }) => quiz;

async function db(table, options = {}) {
  const response = await fetch(`${supabaseUrl}/rest/v1/${table}`, { ...options, headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}`, "content-type": "application/json", ...(options.headers ?? {}) } });
  if (!response.ok) throw new Error(`SUPABASE_${response.status}`);
  return response.status === 204 ? null : response.json();
}

async function getRoom(roomId) {
  if (!useSupabase) return memoryRooms.get(roomId) ?? null;
  const rooms = await db("rooms?room_id=eq." + encodeURIComponent(roomId) + "&select=*");
  if (!rooms[0]) return null;
  const members = await db("members?room_id=eq." + encodeURIComponent(roomId) + "&select=*&order=created_at.asc");
  const answers = await db("answers?room_id=eq." + encodeURIComponent(roomId) + "&select=*");
  // Supabase の snake_case を、画面とメモリ保存で共通の形式にそろえます。
  return {
    roomId: rooms[0].room_id,
    code: rooms[0].code,
    phase: rooms[0].phase,
    createdAt: rooms[0].created_at,
    members: members.map((member) => ({ roomId: member.room_id, userId: member.user_id, name: member.name, entered: member.entered, createdAt: member.created_at })),
    answers: answers.map((answer) => ({ roomId: answer.room_id, userId: answer.user_id, quizId: answer.quiz_id, value: answer.value, correct: answer.correct, domain: answer.domain })),
  };
}
async function saveRoom(room) {
  if (!useSupabase) { memoryRooms.set(room.roomId, room); return; }
  await db("rooms", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ room_id: room.roomId, code: room.code, phase: room.phase, created_at: room.createdAt }) });
}
async function saveMember(member) {
  if (!useSupabase) return;
  await db("members", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ room_id: member.roomId, user_id: member.userId, name: member.name, entered: member.entered, created_at: member.createdAt }) });
}
async function saveAnswer(answer) {
  if (!useSupabase) return;
  await db("answers", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify({ room_id: answer.roomId, user_id: answer.userId, quiz_id: answer.quizId, value: answer.value, correct: answer.correct, domain: answer.domain }) });
}
function membersOf(room) { return room.members ?? []; }
function answersOf(room) { return room.answers ?? []; }
function state(room, viewer) {
  const mine = membersOf(room).find((member) => member.userId === viewer);
  const host = membersOf(room)[0] ?? null;
  const myAnswers = answersOf(room).filter((answer) => answer.userId === viewer);
  const allEntered = membersOf(room).length > 0 && membersOf(room).every((member) => member.entered);
  const allAnswered = membersOf(room).length > 0 && membersOf(room).every((member) => answersOf(room).filter((answer) => answer.userId === member.userId).length === quizzes.length);
  const scores = Object.fromEntries(domains.map((domain) => [domain, { total: 0, correct: 0 }]));
  answersOf(room).forEach((answer) => { scores[answer.domain].total++; if (answer.correct) scores[answer.domain].correct++; });
  const rates = domains.map((domain) => scores[domain].total ? scores[domain].correct / scores[domain].total : 0);
  const average = rates.reduce((sum, rate) => sum + rate, 0) / domains.length;
  const balance = Math.max(0, 1 - Math.max(...rates) + Math.min(...rates));
  const distance = Math.round(300 + average * 900 + balance * 550 + Math.min(membersOf(room).length, 6) * 70);
  return { roomId: room.roomId, code: room.code, phase: room.phase, participantCount: membersOf(room).length, allEntered, allAnswered, isHost: host?.userId === viewer, canStart: host?.userId === viewer && allEntered && room.phase === "lobby", participants: membersOf(room).map((member) => ({ id: member.userId, name: member.name, entered: member.entered, answered: answersOf(room).filter((answer) => answer.userId === member.userId).length, score: answersOf(room).filter((answer) => answer.userId === member.userId && answer.correct).length })), me: mine ? { id: mine.userId, name: mine.name, entered: mine.entered, answers: myAnswers, score: myAnswers.filter((answer) => answer.correct).length } : null, quizzes: ["quiz", "launch", "results"].includes(room.phase) ? quizzes.map(publicQuiz) : [], team: { scores, average, balance, distance } };
}

async function findByCode(value) {
  const wanted = String(value ?? "").trim().toUpperCase();
  if (!useSupabase) return [...memoryRooms.values()].find((room) => room.code === wanted) ?? null;
  const rows = await db("rooms?code=eq." + encodeURIComponent(wanted) + "&select=room_id,code,phase,created_at");
  return rows[0] ? getRoom(rows[0].room_id) : null;
}
async function createRoom() { const room = { roomId: crypto.randomUUID(), code: code(), phase: "lobby", createdAt: new Date().toISOString(), members: [], answers: [] }; await saveRoom(room); return room; }

async function api(request, url) {
  const data = await readBody(request);
  // GET はクエリ、POST は JSON body から部屋とユーザーを受け取ります。
  const roomId = data.roomId ?? url.searchParams.get("roomId");
  const roomCode = data.code ?? url.searchParams.get("code");
  const userId = data.userId ?? url.searchParams.get("userId");
  if (request.method === "POST" && url.pathname === "/createRoom") { const room = await createRoom(); return json({ room: room.code, roomId: room.roomId }, 201); }
  if (request.method === "GET" && url.pathname === "/getQuiz") return json({ quizzes: quizzes.map(publicQuiz) });
  if (request.method === "POST" && url.pathname === "/joinRoomID") {
    const room = roomId ? await getRoom(roomId) : await findByCode(roomCode);
    const name = String(data.name ?? "").trim().slice(0, 24);
    if (!room) return json({ error: "ROOM_NOT_FOUND" }, 404);
    if (!name) return json({ error: "NAME_REQUIRED" }, 400);
    if (room.phase !== "lobby") return json({ error: "ROOM_STARTED" }, 409);
    const member = { roomId: room.roomId, userId: crypto.randomUUID(), name, entered: false, createdAt: new Date().toISOString() };
    room.members.push(member); await saveMember(member); if (!useSupabase) memoryRooms.set(room.roomId, room);
    return json({ userId: member.userId, state: state(room, member.userId) }, 201);
  }
  const room = roomId ? await getRoom(roomId) : await findByCode(roomCode);
  if (!room) return json({ error: "ROOM_NOT_FOUND" }, 404);
  if (request.method === "GET" && url.pathname === "/result") return json({ state: state(room, userId) });
  if (request.method === "GET" && url.pathname === "/state") return json({ state: state(room, userId) });
  if (request.method === "POST" && url.pathname === "/result") {
    if (room.phase !== "launch" && room.phase !== "results") return json({ error: "RESULT_NOT_READY" }, 409);
    room.phase = "results"; await saveRoom(room); if (!useSupabase) memoryRooms.set(room.roomId, room);
    return json({ state: state(room, data.userId) });
  }
  if (request.method === "POST" && url.pathname === "/entry") {
    const member = membersOf(room).find((item) => item.userId === data.userId); if (!member) return json({ error: "USER_NOT_FOUND" }, 404);
    member.entered = true; await saveMember(member); if (!useSupabase) memoryRooms.set(room.roomId, room);
    return json({ state: state(room, member.userId) });
  }
  if (request.method === "POST" && url.pathname === "/start") {
    if (membersOf(room)[0]?.userId !== data.userId) return json({ error: "HOST_ONLY" }, 403);
    if (!membersOf(room).length || !membersOf(room).every((member) => member.entered)) return json({ error: "ENTRY_REQUIRED" }, 400);
    room.phase = "quiz"; await saveRoom(room); if (!useSupabase) memoryRooms.set(room.roomId, room); return json({ state: state(room, data.userId) });
  }
  if (request.method === "POST" && url.pathname === "/answerQuiz") {
    const member = membersOf(room).find((item) => item.userId === data.userId); const quiz = quizzes.find((item) => item.id === data.quizId);
    if (!member || !quiz) return json({ error: "INVALID_ANSWER" }, 400);
    if (room.phase !== "quiz") return json({ error: "QUIZ_NOT_ACTIVE" }, 409);
    const startedAt = Number(data.startedAt);
    if (!Number.isFinite(startedAt) || Date.now() - startedAt > 10000) return json({ error: "TIME_UP" }, 409);
    const answer = { roomId: room.roomId, userId: member.userId, quizId: quiz.id, value: String(data.value ?? ""), correct: String(data.value ?? "") === quiz.answer, domain: quiz.domain };
    const oldAnswerIndex = room.answers.findIndex((item) => item.userId === member.userId && item.quizId === quiz.id);
    if (oldAnswerIndex >= 0) room.answers[oldAnswerIndex] = answer;
    else room.answers.push(answer);
    await saveAnswer(answer);
    if (membersOf(room).every((item) => answersOf(room).filter((entry) => entry.userId === item.userId).length === quizzes.length)) { room.phase = "launch"; await saveRoom(room); }
    if (!useSupabase) memoryRooms.set(room.roomId, room); return json({ state: state(room, member.userId), correctAnswer: quiz.answer });
  }
  return json({ error: "NOT_FOUND" }, 404);
}
async function handler(request) { const url = new URL(request.url); if (["/createRoom", "/joinRoomID", "/getQuiz", "/answerQuiz", "/result", "/entry", "/start", "/state"].includes(url.pathname)) { try { return await api(request, url); } catch (error) { console.error(error); return json({ error: "SERVER_ERROR" }, 500); } } const pathname = url.pathname === "/" ? "/index.html" : url.pathname; try { const file = await Deno.open(new URL(`.${pathname}`, publicDir), { read: true }); const type = pathname.endsWith(".css") ? "text/css" : pathname.endsWith(".js") ? "text/javascript" : "text/html"; return new Response(file.readable, { headers: { "content-type": type } }); } catch { return new Response("Not found", { status: 404 }); } }
console.log(`EngiFar running at http://localhost:${port} (${useSupabase ? "Supabase" : "memory"})`);
Deno.serve({ port }, handler);
