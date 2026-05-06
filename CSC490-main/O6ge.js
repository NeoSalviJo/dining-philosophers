import { supabase } from "../supabase";
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function fmtDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
export async function logMedicationTaken(userId, medicationId) {
  const { error } = await supabase.from("medication_logs").upsert(
    { user_id: userId, medication_id: medicationId, scheduled_date: todayStr(), taken_at: new Date().toISOString() },
    { onConflict: "user_id,medication_id,scheduled_date" }
  );
  if (error) console.error("logMedicationTaken error:", error);
  return !error;
}
export async function unlogMedicationTaken(userId, medicationId) {
  const { error } = await supabase.from("medication_logs")
    .delete()
    .eq("user_id", userId)
    .eq("medication_id", medicationId)
    .eq("scheduled_date", todayStr());
  if (error) console.error("unlogMedicationTaken error:", error);
  return !error;
}
export async function loadTodaysTaken(userId) {
  const { data, error } = await supabase.from("medication_logs")
    .select("medication_id")
    .eq("user_id", userId)
    .eq("scheduled_date", todayStr());
  if (error) {
    console.error("loadTodaysTaken error:", error);
    return new Set();
  }
  return new Set((data || []).map(r => r.medication_id));
}
export async function getDailyAdherence(userId, startDate, endDate) {
  const { data, error } = await supabase.rpc("get_daily_adherence", {
    p_user_id: userId,
    p_start: fmtDate(startDate),
    p_end: fmtDate(endDate),
  });
  if (error) {
    console.error("getDailyAdherence error:", error);
    return [];
  }
  return data || [];
}
export async function getAdherenceStreak(userId) {
  const { data, error } = await supabase.rpc("get_adherence_streak", {
    p_user_id: userId,
  });
  if (error) {
    console.error("getAdherenceStreak error:", error);
    return 0;
  }
  return data ?? 0;
}
export async function getMedicationAdherence(userId, startDate, endDate) {
  const { data, error } = await supabase.rpc("get_medication_adherence", {
    p_user_id: userId,
    p_start: fmtDate(startDate),
    p_end: fmtDate(endDate),
  });
  if (error) {
    console.error("getMedicationAdherence error:", error);
    return [];
  }
  return data || [];
}
export function getWeekStart() {
  const now = new Date();
  const day = now.getDay(); // 0=Sun, 1=Mon, ...
  const diff = day === 0 ? 6 : day - 1; // days since Monday
  const mon = new Date(now);
  mon.setDate(now.getDate() - diff);
  mon.setHours(0, 0, 0, 0);
  return mon;
}
export function dayLabel(dateStr) {
  const today = todayStr();
  if (dateStr === today) return "Today";
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-US", { weekday: "short" });
}
export function requiredDosesFromFrequency(freq) {
  const raw = String(freq || "").trim();
  if (!raw) return 1;
  const f = raw.toLowerCase();

  if (f === "once daily" || /\bonce\s+daily\b/.test(f)) return 1;
  if (f === "twice daily" || /\btwice\s+daily\b/.test(f)) return 2;
  if (f === "three times daily" || /\bthree\s+times\s+daily\b/.test(f)) return 3;
  if (f === "four times daily" || /\bfour\s+times\s+daily\b/.test(f)) return 4;

  if (/\b(4\s*x|qid|q\.?\s*i\.?\s*d\.?)\b/i.test(raw)) return 4;
  if (/\b(3\s*x|tid|t\.?\s*i\.?\s*d\.?)\b/i.test(raw) || f.includes("thrice")) return 3;
  if (/\b(2\s*x|bid|b\.?\s*i\.?\s*d\.?)\b/i.test(raw)) return 2;
  if (/\b(1\s*x|oid|o\.?\s*d\.?)\b/i.test(raw)) return 1;

  const everyH = f.match(/every\s+(\d+)\s*hours?/);
  if (everyH) {
    const h = Math.max(1, parseInt(everyH[1], 10));
    return Math.max(1, Math.min(24, Math.round(24 / h)));
  }

  if (/\b(once|twice)\s+weekly\b|every\s+other\s+day|prn|as needed|at bedtime|with meals|before meals|after meals/.test(f)) {
    return 1;
  }

  if (f.includes("four") && f.includes("daily")) return 4;
  if (f.includes("three") && f.includes("daily")) return 3;
  if (f.includes("twice") || /\b2\s+times\b/.test(f)) return 2;
  if (f.includes("once") || /\b1\s+time\b/.test(f)) return 1;

  return 1;
}

function doseStoreKey(userId) {
  return `mt_dose_counts_${userId}_${todayStr()}`;
}
export function loadTodaysDoseCounts(userId) {
  if (!userId) return {};
  try {
    const raw = localStorage.getItem(doseStoreKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed;
  } catch {
    return {};
  }
}
export function saveTodaysDoseCounts(userId, doseCounts) {
  if (!userId) return;
  try {
    localStorage.setItem(doseStoreKey(userId), JSON.stringify(doseCounts || {}));
  } catch {}
}
