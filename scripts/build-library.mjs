import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keyForPitch, LEVELS } from "../src/types.ts";

const source = fileURLToPath(new URL("../scores/", import.meta.url));
const destination = fileURLToPath(new URL("../public/library/", import.meta.url));

function prepareScore(input, filename) {
  function requireValue(condition, message) {
    if (!condition) throw new Error(`${filename}: ${message}`);
  }
  requireValue(input && typeof input === "object" && !Array.isArray(input), "曲谱应为 JSON 对象");
  const { id, title, artist, bpm, beatsPerBar, level, notes, order } = input;
  requireValue(typeof id === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) && id !== "index", "id 应由小写字母、数字和连字符组成，并避开保留名 index");
  requireValue(typeof title === "string" && title.trim(), "请填写曲名 title");
  requireValue(typeof artist === "string" && artist.trim(), "请填写作者或曲调来源 artist");
  requireValue(LEVELS.includes(level), `level 可选 ${LEVELS.join("、")}`);
  requireValue(Number.isFinite(bpm) && bpm > 0, "bpm 应为正数");
  requireValue(Number.isSafeInteger(beatsPerBar) && beatsPerBar > 0, "beatsPerBar 应为正整数");
  requireValue(order === undefined || Number.isFinite(order), "order 应为有限数");
  requireValue(Array.isArray(notes) && notes.length > 0, "至少需要一个音符");

  let lastEnd = 0;
  const normalizedNotes = notes.map((note, index) => {
    const label = `第 ${index + 1} 个音符`;
    requireValue(note && typeof note === "object", `${label}应为 JSON 对象`);
    const { beat, duration, pitch } = note;
    requireValue(Number.isFinite(beat) && beat >= 0, `${label}的起拍应为非负数`);
    requireValue(Number.isFinite(duration) && duration > 0, `${label}的时值应为正数`);
    const end = beat + duration;
    requireValue(Number.isFinite(end) && end > beat, `${label}结束拍无效`);
    // Adjacent decimal beat values can differ by a floating-point rounding error.
    const tolerance = Number.EPSILON * Math.max(1, beat, lastEnd) * 2;
    requireValue(index === 0 || (beat > notes[index - 1].beat && beat >= lastEnd - tolerance), `${label}顺序错误或与前一音重叠，口琴仅支持单音`);
    try {
      keyForPitch(pitch);
    } catch (error) {
      throw new Error(`${filename}: ${label}，${error.message}`);
    }
    lastEnd = end;
    return { beat, duration, pitch };
  });

  const requestedEnd = input.totalBeats === undefined ? lastEnd : input.totalBeats;
  const tolerance = Number.EPSILON * lastEnd * 2;
  requireValue(Number.isFinite(requestedEnd) && requestedEnd > 0 && requestedEnd >= lastEnd - tolerance, "totalBeats 应覆盖最后一个音符");
  const totalBeats = Math.max(lastEnd, requestedEnd);
  requireValue(Number.isFinite(totalBeats * 60 / bpm), "曲谱时长超出可表示范围");
  const summary = { id, title, artist, level, bpm, beatsPerBar, totalBeats, noteCount: notes.length };
  return { summary, score: { ...summary, notes: normalizedNotes }, order: order ?? Infinity };
}

async function writeJson(name, value) {
  const target = join(destination, name);
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value) + "\n");
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

const songs = [];
const ids = new Set();
const files = (await readdir(source)).filter(name => name.endsWith(".json")).sort();
if (!files.length) throw new Error("scores/ 中没有曲谱");
for (const filename of files) {
  const data = await readFile(join(source, filename), "utf8");
  let input;
  try {
    input = JSON.parse(data);
  } catch (error) {
    throw new Error(`${filename}: ${error.message}`);
  }
  const song = prepareScore(input, filename);
  if (ids.has(song.summary.id)) throw new Error(`${filename}: 重复 id ${song.summary.id}`);
  if (song.summary.id !== basename(filename, ".json")) throw new Error(`${filename}: 文件名应与 id 一致`);
  ids.add(song.summary.id);
  songs.push(song);
}

// Publish the index last so readers only discover fully written score files.
songs.sort((a, b) => a.order - b.order || a.summary.id.localeCompare(b.summary.id, "en"));
await mkdir(destination, { recursive: true });
await Promise.all(songs.map(({ score }) => writeJson(score.id + ".json", score)));
await writeJson("index.json", { songs: songs.map(({ summary }) => summary) });
for (const name of await readdir(destination)) {
  if (name.endsWith(".json") && name !== "index.json" && !ids.has(basename(name, ".json"))) {
    await rm(join(destination, name));
  }
}
console.log(`已生成 ${songs.length} 首曲谱与曲库索引。`);
