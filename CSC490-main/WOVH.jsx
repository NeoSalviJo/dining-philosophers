import { useState, useEffect, useCallback, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Pill, Calendar, Plus, Check, AlertCircle, Flame, Loader2, TrendingUp, Bell, CheckCircle2, Pencil, Trash2, X, ChevronRight, Info, AlertTriangle, Shield, MessageCircle, History, BarChart2, Clock, Heart, ArrowUp, Stethoscope } from "lucide-react";
import { supabase } from "../../supabase";
import { COLS, TIPS, PRESCRIPTION_STATUS_LABELS } from "../../lib/constants";
import { to12h } from "../../lib/utils";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useClock } from "../../hooks/useClock";
import Ring from "../../components/common/Ring";
import AppointmentRow from "../../components/appointments/AppointmentRow";
import { logMedicationTaken, unlogMedicationTaken, getAdherenceStreak, getDailyAdherence, getWeekStart, localDateStr } from "../../lib/adherence";

// Fetch drug info from OpenFDA (free, no key needed)
async function fetchDrugInfo(medName) {
  const name = medName.replace(/\s*\(.*?\)\s*/g, "").trim(); // strip brand name in parens
  const url = `https://api.fda.gov/drug/label.json?search=openfda.brand_name:"${encodeURIComponent(name)}"+openfda.generic_name:"${encodeURIComponent(name)}"&limit=1`;
  try {
    const res = await fetch(url);
    if (!res.ok) {
      // fallback: search by generic name only
      const res2 = await fetch(`https://api.fda.gov/drug/label.json?search=${encodeURIComponent(name)}&limit=1`);
      if (!res2.ok) return null;
      const d2 = await res2.json();
      return d2.results?.[0] || null;
    }
    const d = await res.json();
    return d.results?.[0] || null;
  } catch { return null; }
}

function formatDur(sec) {
  if (sec == null || sec < 0) return "0s";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const p = [];
  if (h) p.push(`${h}h`);
  if (m || h) p.push(`${m}m`);
  p.push(`${r}s`);
  return p.join(" ");
}

export default function Dashboard({ user, meds, setMeds, onAdd, onEdit, onDelete, onChat, displayName, onEditName, onNavigateTab }) {
  const now = useClock();
  const isMob = useIsMobile();
  const taken = meds.filter(m => m.taken).length;
  const total = meds.length;
  const pct = total ? Math.round(taken / total * 100) : 0;
  const hr = now.getHours();
  const greet = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const tip = TIPS[now.getDate() % TIPS.length];
  const name = displayName || user?.displayName || user?.email?.split("@")[0] || "there";
  const t1 = "var(--t1)", t2 = "var(--t2)", t3 = "var(--t3)";
  const toMins = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const curMins = hr * 60 + now.getMinutes();
  const overdueMeds = [...meds].filter(m => !m.taken && toMins(m.time) < curMins);

  const [weekAdh, setWeekAdh] = useState([]);
  const [prevWeekAdh, setPrevWeekAdh] = useState([]);
  const [streak, setStreak] = useState(0);
  const [apptDoctor, setApptDoctor] = useState(null);
  const [modal, setModal] = useState(null);
  const [drugInfo, setDrugInfo] = useState(null); // { med, data, loading }

  async function openDrugInfo(med) {
    setDrugInfo({ med, data: null, loading: true });
    const data = await fetchDrugInfo(med.name);
    setDrugInfo({ med, data, loading: false });
  } // { title, content }

  const toggle = useCallback(async (id) => {
    const med = meds.find(m => m.id === id);
    if (!med) return;
    const wasTaken = med.taken;
    setMeds(ms => ms.map(m => m.id === id ? { ...m, taken: !m.taken } : m));
    if (wasTaken) await unlogMedicationTaken(user.id, id);
    else await logMedicationTaken(user.id, id);
  }, [meds, user?.id, setMeds]);

  const [prescriptions, setPrescriptions] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [careTeam, setCareTeam] = useState([]);

  useEffect(() => {
    if (!user?.id) return;
    (async () => {
      const [pRes, nRes, aRes] = await Promise.all([
        supabase.from("prescriptions").select("id,status,created_at,notes").eq("patient_id", user.id).order("created_at", { ascending: false }).limit(10),
        supabase.from("notifications").select("id,type,title,body,read_at,created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(5),
        supabase.from("appointments").select("id,date,time,type,notes,status,reschedule_request,doctor_id").eq("patient_id", user.id).in("status", ["scheduled", "rescheduled"]).order("date", { ascending: true }).limit(10),
      ]);
      setPrescriptions(pRes.data || []); setNotifications(nRes.data || []); setAppointments(aRes.data || []);
      getAdherenceStreak(user.id).then(s => setStreak(s));
      const profRes = await supabase.from("profiles").select("primary_doctor_id,primary_pharmacist_id,care_team").eq("id", user.id).single();
      const pd = profRes.data?.primary_doctor_id;
      const pp = profRes.data?.primary_pharmacist_id;
      const rawTeam = profRes.data?.care_team;
      const teamList = [];
      if (Array.isArray(rawTeam) && rawTeam.length > 0) {
        const ids = [...new Set(rawTeam.map((e) => e?.doctor_id).filter(Boolean))];
        if (ids.length > 0) {
          const { data: docRows } = await supabase.from("profiles").select("id,first_name,last_name,role,specialty,pharmacy_name,email").in("id", ids);
          const byId = Object.fromEntries((docRows || []).map((d) => [d.id, d]));
          for (const entry of rawTeam) {
            const doc = entry?.doctor_id ? byId[entry.doctor_id] : null;
            if (doc) teamList.push({ ...doc, careLabel: entry.label || "Doctor" });
          }
        }
      } else if (pd) {
        const { data: solo } = await supabase.from("profiles").select("id,first_name,last_name,role,specialty,pharmacy_name,email").eq("id", pd).single();
        if (solo) teamList.push({ ...solo, careLabel: "Primary care" });
      }
      if (pp) {
        const { data: ph } = await supabase.from("profiles").select("id,first_name,last_name,role,specialty,pharmacy_name,email").eq("id", pp).single();
        if (ph) teamList.push({ ...ph, careLabel: null });
      }
      setCareTeam(teamList);
    })();
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    const mon = getWeekStart();
    const end = new Date(mon);
    end.setDate(mon.getDate() + 6);
    getDailyAdherence(user.id, mon, end).then(setWeekAdh).catch(() => setWeekAdh([]));
    const prevMon = new Date(mon);
    prevMon.setDate(prevMon.getDate() - 7);
    const prevEnd = new Date(prevMon);
    prevEnd.setDate(prevEnd.getDate() + 6);
    getDailyAdherence(user.id, prevMon, prevEnd).then(setPrevWeekAdh).catch(() => setPrevWeekAdh([]));
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    const channels = [];
    channels.push(supabase.channel(`pt-rx-${user.id}`).on("postgres_changes", { event: "*", schema: "public", table: "prescriptions", filter: `patient_id=eq.${user.id}` }, (payload) => {
      if (payload.eventType === "INSERT") setPrescriptions(prev => prev.some(p => p.id === payload.new.id) ? prev : [payload.new, ...prev]);
      else if (payload.eventType === "UPDATE") setPrescriptions(prev => prev.map(p => p.id === payload.new.id ? { ...p, ...payload.new } : p));
      else if (payload.eventType === "DELETE") setPrescriptions(prev => prev.filter(p => p.id !== payload.old.id));
    }).subscribe());
    channels.push(supabase.channel(`pt-notif-${user.id}`).on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` }, (payload) => {
      if (payload.eventType === "INSERT") setNotifications(prev => prev.some(n => n.id === payload.new.id) ? prev : [payload.new, ...prev]);
      else if (payload.eventType === "UPDATE") setNotifications(prev => prev.map(n => n.id === payload.new.id ? { ...n, ...payload.new } : n));
      else if (payload.eventType === "DELETE") setNotifications(prev => prev.filter(n => n.id !== payload.old.id));
    }).subscribe());
    channels.push(supabase.channel(`pt-appt-${user.id}`).on("postgres_changes", { event: "*", schema: "public", table: "appointments", filter: `patient_id=eq.${user.id}` }, (payload) => {
      if (payload.eventType === "INSERT") { if (["scheduled", "rescheduled"].includes(payload.new.status)) setAppointments(prev => prev.some(a => a.id === payload.new.id) ? prev : [...prev, payload.new]); }
      else if (payload.eventType === "UPDATE") { if (payload.new.status === "cancelled") setAppointments(prev => prev.filter(a => a.id !== payload.new.id)); else setAppointments(prev => prev.map(a => a.id === payload.new.id ? { ...a, ...payload.new } : a)); }
      else if (payload.eventType === "DELETE") setAppointments(prev => prev.filter(a => a.id !== payload.old.id));
    }).subscribe());
    return () => { channels.forEach(c => supabase.removeChannel(c)); };
  }, [user?.id]);

  const uiFont = "'Inter', system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
  const cardSh = "0 4px 24px rgba(15, 23, 42, 0.07), 0 1px 2px rgba(15, 23, 42, 0.04)";

  const nextAppt = appointments[0];
  const daysToAppt = nextAppt?.date
    ? Math.max(0, Math.round((new Date(`${nextAppt.date}T12:00:00`).getTime() - new Date(new Date().toDateString()).getTime()) / 86400000))
    : null;

  useEffect(() => {
    const id = nextAppt?.doctor_id;
    if (!id) {
      setApptDoctor(null);
      return;
    }
    let cancel = false;
    supabase.from("profiles").select("first_name,last_name").eq("id", id).single().then(({ data, error }) => {
      if (cancel || error || !data) return;
      setApptDoctor([data.first_name, data.last_name].filter(Boolean).join(" ") || null);
    });
    return () => { cancel = true; };
  }, [nextAppt?.doctor_id]);

  const refillsDue = prescriptions.filter((p) => p.status && p.status !== "picked_up").length;
  const apptLabel = nextAppt
    ? `${new Date(`${nextAppt.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })}${nextAppt.time ? `, ${to12h(nextAppt.time)}` : ""}`
    : "None scheduled";
  const apptSubline = nextAppt
    ? [nextAppt.type, apptDoctor ? `Dr. ${apptDoctor}` : null].filter(Boolean).join(" · ") || "Appointment"
    : null;

  const nextDoseHero = useMemo(() => {
    const untaken = meds.filter((m) => !m.taken);
    const cur = now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds();
    const parseT = (t) => {
      const [h, mi] = String(t).split(":").map(Number);
      return h * 3600 + mi * 60;
    };
    if (!untaken.length) {
      return {
        label: "All done",
        countdown: "—",
        line: "All medications taken",
        sched: "Great work today",
        ringPct: 100
      };
    }
    const sorted = [...untaken].sort((a, b) => parseT(a.time) - parseT(b.time));
    const first = sorted[0];
    const tsec = parseT(first.time);
    let secUntil;
    let sched;
    if (tsec > cur) {
      secUntil = tsec - cur;
      sched = `Today, ${to12h(first.time)}`;
    } else {
      secUntil = 86400 - cur + tsec;
      sched = `Tomorrow, ${to12h(first.time)}`;
    }
    const line = sorted
      .slice(0, 2)
      .map((m) => m.name)
      .join(", ");
    const more = sorted.length - 2;
    const nameLine = more > 0 ? `${line} +${more} more` : line;
    const ringPct = Math.min(100, Math.max(12, 100 - (secUntil / (18 * 3600)) * 40));
    return { label: "Next dose in", countdown: formatDur(secUntil), line: nameLine, sched, ringPct };
  }, [meds, now]);

  const weekBars = useMemo(() => {
    const mon = getWeekStart();
    const todayStr = localDateStr(now);
    const short = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const map = Object.fromEntries(
      (weekAdh || []).map((r) => {
        const k = typeof r.log_date === "string" ? r.log_date.slice(0, 10) : localDateStr(r.log_date);
        return [k, Math.round(Number(r.adherence_pct) || 0)];
      })
    );
    const rows = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      const key = localDateStr(d);
      const isFuture = key > todayStr;
      const isToday = key === todayStr;
      let p = 0;
      if (isFuture) p = 0;
      else if (isToday) p = pct;
      else p = map[key] ?? 0;
      rows.push({ label: short[i], p, isFuture, isToday, key });
    }
    const past = rows.filter((r) => !r.isFuture);
    const wAvg = past.length ? Math.round(past.reduce((s, r) => s + r.p, 0) / past.length) : 0;
    return { rows, wAvg };
  }, [weekAdh, now, pct]);

  const prevWeekAvg = useMemo(() => {
    if (!prevWeekAdh.length) return null;
    const vals = prevWeekAdh.map((r) => Math.round(Number(r.adherence_pct) || 0));
    return Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  }, [prevWeekAdh]);

  const bestDay = useMemo(() => {
    const past = weekBars.rows.filter((r) => !r.isFuture);
    if (!past.length) return null;
    const best = past.reduce((a, b) => (b.p > a.p ? b : a));
    return { label: best.label, p: best.p };
  }, [weekBars.rows]);

  const vsLastWeek = prevWeekAvg != null ? weekBars.wAvg - prevWeekAvg : null;

  const weekRingCol = weekBars.wAvg >= 80 ? "#10b981" : weekBars.wAvg >= 40 ? "#f59e0b" : "#ef4444";

  const quickActions = [
    { label: "Add Medication", icon: Plus, onClick: onAdd, bg: "rgba(37,99,235,.1)", c: "#2563eb" },
    { label: "Message Doctor", icon: MessageCircle, onClick: () => onNavigateTab?.("messages"), bg: "rgba(124,58,237,.12)", c: "#7c3aed" },
    { label: "View History", icon: History, onClick: () => onNavigateTab?.("medication-history"), bg: "rgba(234, 179, 8, 0.14)", c: "#a16207" },
    { label: "Book Appointment", icon: Calendar, onClick: () => onNavigateTab?.("appointments"), bg: "rgba(239,68,68,.1)", c: "#dc2626" },
  ];

  function openMedsModal() {
    setModal({
      title: "Today's Medications",
      content: (
        <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
          {meds.length === 0 ? <p style={{ color: t3, fontSize: 13, textAlign: "center", padding: "20px 0" }}>No medications yet.</p> :
            [...meds].sort((a, b) => a.time.localeCompare(b.time)).map((med, i) => {
              const col = COLS[med.color] || COLS.blue;
              const isOverdue = !med.taken && toMins(med.time) < curMins;
              return (
                <div key={med.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", background: "var(--s1)", border: `1px solid ${isOverdue ? "rgba(185,28,28,.2)" : "var(--b1)"}`, borderRadius: 14, position: "relative", overflow: "hidden" }}>
                  <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 4, background: med.taken ? "var(--b1)" : col.a, borderRadius: "14px 0 0 14px" }} />
                  <div style={{ width: 38, height: 38, borderRadius: 12, background: med.taken ? "var(--s2)" : col.d, border: `1.5px solid ${med.taken ? "var(--b1)" : col.b}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, marginLeft: 6 }}>
                    <Pill size={16} color={med.taken ? t3 : col.a} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ color: t1, fontSize: 13.5, fontWeight: 700, margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{med.name}</p>
                    <p style={{ color: t3, fontSize: 12, marginTop: 2 }}>{med.dosage}{med.freq ? ` · ${med.freq}` : ""} · {to12h(med.time)}</p>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    <button onClick={() => { setModal(null); openDrugInfo(med); }} title="Drug information" style={{ width: 28, height: 28, borderRadius: 8, border: "1px solid var(--b1)", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--p)" }}><Info size={12} /></button>
                    {!isMob && <button onClick={() => onEdit(med)} style={{ width: 28, height: 28, borderRadius: 8, border: "1px solid var(--b1)", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: t3 }}><Pencil size={12} /></button>}
                    {!isMob && <button onClick={() => onDelete(med.id)} style={{ width: 28, height: 28, borderRadius: 8, border: "1px solid rgba(185,28,28,.2)", background: "rgba(185,28,28,.05)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--ro)" }}><Trash2 size={12} /></button>}
                    <button onClick={() => toggle(med.id)} style={{ width: 34, height: 34, borderRadius: 10, border: "none", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", background: med.taken ? "var(--gr)" : "var(--s2)", transition: "all .2s" }}>
                      <Check size={14} color={med.taken ? "#fff" : t3} />
                    </button>
                  </div>
                </div>
              );
            })}
        </div>
      )
    });
  }

  function openApptsModal() {
    setModal({
      title: "Upcoming Appointments",
      content: appointments.length === 0
        ? <p style={{ color: t3, fontSize: 13, textAlign: "center", padding: "20px 0" }}>No upcoming appointments.</p>
        : <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
            {appointments.map(appt => (
              <AppointmentRow key={appt.id} appt={appt}
                onCancel={id => setAppointments(as => as.filter(a => a.id !== id))}
                onRescheduled={(id, req) => setAppointments(as => as.map(a => a.id === id ? { ...a, reschedule_request: req, status: "rescheduled" } : a))} />
            ))}
          </div>
    });
  }

  function openRxModal() {
    setModal({
      title: "Prescriptions",
      content: prescriptions.length === 0
        ? <p style={{ color: t3, fontSize: 13, textAlign: "center", padding: "20px 0" }}>No prescriptions found.</p>
        : <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {prescriptions.map(pr => (
              <div key={pr.id} style={{ padding: "10px 14px", borderRadius: 12, background: "var(--s2)", border: "1px solid var(--b0)" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ color: t3, fontSize: 12 }}>{new Date(pr.created_at).toLocaleDateString()}</span>
                  <span style={{ padding: "2px 8px", borderRadius: 99, fontSize: 10.5, fontWeight: 700, background: pr.status === "ready" ? "rgba(5,150,105,.12)" : (pr.status === "filled" || pr.status === "picked_up") ? "var(--pd)" : "rgba(217,119,6,.12)", color: pr.status === "ready" ? "var(--gr)" : (pr.status === "filled" || pr.status === "picked_up") ? "var(--p)" : "var(--am)" }}>
                    {PRESCRIPTION_STATUS_LABELS[pr.status] || pr.status}
                  </span>
                </div>
                {pr.notes && <p style={{ color: t2, fontSize: 12, marginTop: 6, lineHeight: 1.5 }}>{pr.notes}</p>}
              </div>
            ))}
          </div>
    });
  }

  function openNotifModal() {
    setModal({
      title: "Notifications",
      content: (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {notifications.length === 0 && <p style={{ color: t3, fontSize: 13, textAlign: "center", padding: "20px 0" }}>No notifications.</p>}
          {notifications.map(n => (
            <motion.div key={n.id} layout style={{ padding: "10px 12px", borderRadius: 11, background: n.read_at ? "var(--s2)" : "rgba(37,99,235,.06)", border: `1px solid ${n.read_at ? "var(--b0)" : "rgba(37,99,235,.14)"}`, display: "flex", alignItems: "flex-start", gap: 10 }}>
              <div style={{ flex: 1 }}>
                <p style={{ color: t1, fontSize: 12.5, fontWeight: n.read_at ? 500 : 700, margin: 0 }}>{n.title}</p>
                {n.body && <p style={{ color: t3, fontSize: 11.5, marginTop: 3, marginBottom: 0, lineHeight: 1.5 }}>{n.body}</p>}
              </div>
              <button onClick={async () => {
                if (!n.read_at) await supabase.from("notifications").update({ read_at: new Date().toISOString() }).eq("id", n.id);
                setNotifications(prev => prev.filter(x => x.id !== n.id));
              }} style={{ flexShrink: 0, background: "none", border: "none", cursor: "pointer", color: t3, padding: 2, display: "flex", opacity: .5 }}><X size={13} /></button>
            </motion.div>
          ))}
        </div>
      )
    });
  }

  function openCareTeamModal() {
    setModal({
      title: "My Care Team",
      content: (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {careTeam.map(p => {
            const isDoc = p.role === "doctor";
            const nm = [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email;
            const specialty = isDoc ? (p.specialty || "Doctor") : (p.pharmacy_name || "Pharmacist");
            const detail = p.careLabel != null ? `${p.careLabel} · ${specialty}` : specialty;
            const color = isDoc ? "var(--p)" : "var(--pha-p)";
            const bg = isDoc ? "var(--pd)" : "rgba(124,58,237,.1)";
            return (
              <div key={`${p.id}-${p.careLabel ?? "ph"}`} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", borderRadius: 13, background: "var(--s2)", border: "1px solid var(--b0)" }}>
                <div style={{ width: 38, height: 38, borderRadius: 12, background: bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <span style={{ color, fontSize: 16, fontWeight: 800, fontFamily: "'Playfair Display',serif" }}>{nm[0]?.toUpperCase() || "?"}</span>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ color: t1, fontSize: 13.5, fontWeight: 700, margin: 0 }}>{isDoc ? `Dr. ${nm}` : nm}</p>
                  <p style={{ color, fontSize: 12, marginTop: 2, fontWeight: 600 }}>{detail}</p>
                </div>
                <span style={{ padding: "3px 9px", borderRadius: 99, fontSize: 10.5, fontWeight: 700, background: bg, color, flexShrink: 0 }}>{p.careLabel != null ? p.careLabel : (isDoc ? "Doctor" : "Pharmacist")}</span>
              </div>
            );
          })}
        </div>
      )
    });
  }

  const medRows = useMemo(() => [...meds].sort((a, b) => a.time.localeCompare(b.time)), [meds]);

  return (
    <div style={{ flex: 1, fontFamily: uiFont }}>
      <div className="patient-dashboard-canvas" style={{ maxWidth: 1280, margin: "0 auto", padding: isMob ? "16px 14px 56px" : "24px 28px 48px", background: "#f3f4f6", minHeight: "100%" }}>

        {/* Top stats — MedTrack reference */}
        <div style={{ display: "grid", gridTemplateColumns: isMob ? "repeat(2, minmax(0,1fr))" : "repeat(4, minmax(0,1fr))", gap: 14, marginBottom: 20 }}>
          {[
            { l: "Doses taken today", v: `${taken} / ${total || 0}`, I: CheckCircle2, c: "#10b981", bg: "rgba(16,185,129,.12)", onClick: openMedsModal, bar: true, mot: "Keep it up!", motC: "#059669" },
            { l: "Day streak", v: String(streak), I: Flame, c: "#f59e0b", bg: "rgba(245,158,11,.12)", onClick: null, bar: false, mot: "Keep it going!", motC: "#d97706" },
            { l: "Week average", v: `${weekBars.wAvg}%`, I: TrendingUp, c: "#2563eb", bg: "rgba(37,99,235,.1)", onClick: null, bar: false, mot: "Keep building!", motC: "#2563eb" },
            { l: "Active medications", v: String(total), I: Pill, c: "#7c3aed", bg: "rgba(124,58,237,.1)", onClick: openMedsModal, bar: false, manage: true },
          ].map((s) => {
            const Inner = (
              <>
                <div style={{ width: 40, height: 40, borderRadius: 12, background: s.bg, marginBottom: 10, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <s.I size={18} color={s.c} strokeWidth={2.2} />
                </div>
                <p style={{ color: "#0f172a", fontSize: 22, fontWeight: 700, fontVariantNumeric: "tabular-nums", margin: "0 0 2px", letterSpacing: "-0.02em" }}>{s.v}</p>
                <p style={{ color: "#64748b", fontSize: 10, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", margin: "0 0 4px" }}>{s.l}</p>
                {s.mot ? <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: s.motC }}>{s.mot}</p> : null}
                {s.bar && total > 0 ? (
                  <div style={{ height: 4, borderRadius: 4, background: "#e2e8f0", marginTop: 8, overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${pct}%`, borderRadius: 4, background: "linear-gradient(90deg, #6ee7b7, #10b981)" }} />
                  </div>
                ) : null}
                {s.manage ? (
                  <p style={{ margin: "8px 0 0", color: "#7c3aed", fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 2 }}>
                    Manage <ChevronRight size={14} />
                  </p>
                ) : null}
              </>
            );
            return s.onClick ? (
              <motion.button type="button" key={s.l} className="au" whileHover={{ y: -2, boxShadow: cardSh }} onClick={s.onClick}
                style={{ textAlign: "left", background: "#fff", border: "1px solid rgba(15,23,42,.06)", borderRadius: 16, padding: "16px 14px 14px", cursor: "pointer", boxShadow: "0 2px 12px rgba(15,23,42,.04)", fontFamily: "inherit" }}>
                {Inner}
              </motion.button>
            ) : (
              <motion.div key={s.l} className="au" whileHover={{ y: -2, boxShadow: cardSh }}
                style={{ textAlign: "left", background: "#fff", border: "1px solid rgba(15,23,42,.06)", borderRadius: 16, padding: "16px 14px 14px", boxShadow: "0 2px 12px rgba(15,23,42,.04)" }}>
                {Inner}
              </motion.div>
            );
          })}
        </div>

        {/* Hero: white card — greeting | next-dose ring | quick actions */}
        <motion.section className="au" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} style={{ marginBottom: 20, borderRadius: 20, padding: isMob ? 18 : 24, background: "#ffffff", border: "1px solid rgba(15, 23, 42, 0.06)", boxShadow: cardSh }}>
          <div style={{ display: "grid", gridTemplateColumns: isMob ? "1fr" : "minmax(0, 1.05fr) minmax(200px, auto) minmax(0, 1.05fr)", gap: isMob ? 20 : 20, alignItems: "start" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <h1 style={{ margin: 0, fontSize: isMob ? 24 : 28, fontWeight: 700, color: "#0f172a", letterSpacing: "-0.02em" }}>
                  {greet}, <span style={{ color: "#2563eb" }}>{name}</span>
                </h1>
                {onEditName ? (
                  <button type="button" title="Edit name" onClick={onEditName} style={{ width: 32, height: 32, borderRadius: 8, border: "1px solid #e2e8f0", background: "#f8fafc", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#64748b" }}><Pencil size={14} /></button>
                ) : null}
              </div>
              <p style={{ color: "#64748b", fontSize: 13, margin: "10px 0 0", fontVariantNumeric: "tabular-nums" }}>
                {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
                <span style={{ margin: "0 8px", opacity: 0.45 }}>|</span>
                {now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true })}
              </p>
              <div style={{ marginTop: 16, padding: 16, background: "#f8fafc", borderRadius: 14, border: "1px solid #e2e8f0" }}>
                <p style={{ margin: 0, fontSize: 14, color: "#0f172a" }}><span style={{ fontWeight: 700 }}>{taken} of {total || 0}</span> <span style={{ color: "#64748b", fontWeight: 500 }}>doses taken today</span></p>
                {total > 0 ? <div style={{ height: 8, borderRadius: 99, background: "#e2e8f0", marginTop: 12, overflow: "hidden" }}><div style={{ height: "100%", width: `${pct}%`, background: "linear-gradient(90deg, #2563eb, #3b82f6)", borderRadius: 99 }} /></div> : null}
                <p style={{ margin: "8px 0 0", fontSize: 12, color: "#64748b" }}>
                  {total === 0
                    ? "Add medications to start tracking your doses."
                    : taken === total
                      ? "All scheduled doses are complete for today."
                      : "Keep logging your doses to stay on track."}
                </p>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "center", width: "100%" }}>
              <div className="patient-next-dose-ring" style={{ filter: "drop-shadow(0 4px 20px rgba(37,99,235,.1))" }}>
                <Ring size={isMob ? 168 : 196} stroke={10} color="#2563eb" trackColor="#e5e7eb" pct={nextDoseHero.ringPct}>
                  <div style={{ textAlign: "center", padding: "0 10px", maxWidth: 200 }}>
                    <Clock size={22} color="#2563eb" strokeWidth={2.2} style={{ margin: "0 auto 6px" }} />
                    <p style={{ margin: 0, color: "#64748b", fontSize: 8, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase" }}>{nextDoseHero.label}</p>
                    <p style={{ margin: "4px 0 0", color: "#0f172a", fontSize: isMob ? 18 : 20, fontWeight: 800, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.02em" }}>{meds.filter((m) => !m.taken).length ? nextDoseHero.countdown : "—"}</p>
                    <p style={{ margin: "6px 0 0", color: "#2563eb", fontSize: 11.5, fontWeight: 500, lineHeight: 1.35 }}>{nextDoseHero.line}</p>
                    <p style={{ margin: "4px 0 0", color: "#64748b", fontSize: 11 }}>{nextDoseHero.sched}</p>
                  </div>
                </Ring>
              </div>
            </div>
            <div style={{ minWidth: 0, width: "100%" }}>
              <p style={{ margin: "0 0 10px", color: "#64748b", fontSize: 10, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase" }}>Quick actions</p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                {quickActions.map((a) => (
                  <button key={a.label} type="button" onClick={a.onClick} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6, padding: "10px 12px", borderRadius: 10, border: "1px solid rgba(15,23,42,.08)", background: a.bg, cursor: "pointer", color: a.c, fontWeight: 600, fontSize: 12, textAlign: "left", fontFamily: "inherit" }}>
                    <a.icon size={16} strokeWidth={2} />
                    {a.label}
                  </button>
                ))}
              </div>
              <div style={{ marginTop: 12, display: "flex", gap: 10, padding: 12, borderRadius: 12, background: "rgba(239,246,255,.95)", border: "1px solid rgba(37,99,235,.1)" }}>
                <Shield size={16} color="#2563eb" style={{ flexShrink: 0, marginTop: 2 }} />
                <p style={{ margin: 0, fontSize: 12, color: "#334155", lineHeight: 1.45 }}><strong style={{ color: "#1d4ed8" }}>Stay consistent, stay healthy</strong> — {tip}</p>
              </div>
            </div>
          </div>
        </motion.section>

        {overdueMeds.length > 0 && (
          <div role="button" tabIndex={0} onClick={openMedsModal} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openMedsModal(); } }} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "11px 16px", marginBottom: 20, borderRadius: 10, background: "rgba(254, 242, 242, 0.9)", border: "1px solid rgba(252, 165, 165, 0.55)", cursor: "pointer" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
              <AlertTriangle size={18} color="#dc2626" style={{ flexShrink: 0 }} />
              <p style={{ margin: 0, color: "#7f1d1d", fontSize: 13, fontWeight: 500, lineHeight: 1.4 }}><strong style={{ fontWeight: 800 }}>{overdueMeds.length} overdue dose{overdueMeds.length === 1 ? "" : "s"}</strong> today. Tap to review and mark as taken.</p>
            </div>
            <span style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 2, padding: "6px 12px", borderRadius: 8, background: "#ef4444", color: "#fff", fontSize: 11, fontWeight: 700 }}>Review all <ChevronRight size={14} /></span>
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: isMob ? "1fr" : "1.5fr 1fr", gap: 20, marginBottom: 20, alignItems: "start" }}>
          <section style={{ background: "#fff", border: "1px solid rgba(15,23,42,.06)", borderRadius: 20, boxShadow: cardSh, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8, padding: "16px 20px 12px", borderBottom: "1px solid #f1f5f9" }}>
              <div style={{ display: "flex", gap: 10 }}>
                <div style={{ width: 40, height: 40, borderRadius: 12, background: "rgba(37,99,235,.1)", display: "flex", alignItems: "center", justifyContent: "center" }}><Pill size={18} color="#2563eb" /></div>
                <div>
                  <p style={{ margin: 0, fontSize: 15, fontWeight: 700, color: "#0f172a" }}>Today&apos;s medications</p>
                  <p style={{ margin: "4px 0 0", fontSize: 12, color: "#64748b" }}>{taken} of {total} doses taken{overdueMeds.length ? <span style={{ color: "#b91c1c", fontWeight: 600 }}> · {overdueMeds.length} overdue</span> : null}</p>
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <button type="button" onClick={() => onNavigateTab?.("medications")} style={{ border: "none", background: "none", color: "#2563eb", fontSize: 11, fontWeight: 600, cursor: "pointer" }}>View all</button>
                {overdueMeds.length > 0 ? <button type="button" onClick={openMedsModal} style={{ display: "block", border: "none", background: "none", color: "#b91c1c", fontSize: 10, fontWeight: 600, cursor: "pointer", marginTop: 2 }}>View overdue</button> : null}
              </div>
            </div>
            <div style={{ padding: "8px 16px 16px" }}>
              {meds.length === 0 ? <p style={{ color: "#64748b", fontSize: 13, margin: 0 }}>Add a medication to see your schedule.</p> : null}
              {medRows.map((med, i) => {
                const isOverdue = !med.taken && toMins(med.time) < curMins;
                const tlab = to12h(med.time);
                return (
                  <div key={med.id} style={{ display: "grid", gridTemplateColumns: isMob ? "48px 1fr" : "56px 1fr auto", gap: 10, alignItems: "center", padding: "12px 0", borderTop: i === 0 ? "none" : "1px solid #f1f5f9" }}>
                    <div style={{ minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 10, background: isOverdue ? "#fef2f2" : "rgba(239,246,255,.9)", border: `1px solid ${isOverdue ? "rgba(252,165,165,.5)" : "rgba(191,219,254,.5)"}` }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: isOverdue ? "#dc2626" : "#0f172a" }}>{tlab}</span>
                    </div>
                    <div>
                      <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#0f172a" }}>{med.name}</p>
                      <p style={{ margin: "2px 0 0", fontSize: 11, color: "#64748b" }}>{[med.dosage, med.freq].filter(Boolean).join(" · ")}</p>
                      {isMob ? (
                        <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                          {isOverdue ? <span style={{ padding: "2px 8px", borderRadius: 99, background: "rgba(254,226,226,.9)", color: "#b91c1c", fontSize: 10, fontWeight: 700 }}>Overdue</span> : null}
                          <button type="button" onClick={() => toggle(med.id)} style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid #2563eb", background: "#fff", color: "#2563eb", fontSize: 11, fontWeight: 600, cursor: "pointer" }}>Log dose</button>
                        </div>
                      ) : null}
                    </div>
                    {!isMob ? (
                      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
                        {isOverdue ? <span style={{ padding: "2px 8px", borderRadius: 99, background: "rgba(254,226,226,.9)", color: "#b91c1c", fontSize: 10, fontWeight: 700 }}>Overdue</span> : <span style={{ padding: "2px 8px", borderRadius: 99, background: "#f1f5f9", color: "#64748b", fontSize: 10, fontWeight: 600 }}>Scheduled</span>}
                        <button type="button" onClick={() => toggle(med.id)} style={{ padding: "4px 12px", borderRadius: 8, border: "1px solid #2563eb", background: "#fff", color: "#2563eb", fontSize: 10, fontWeight: 600, cursor: "pointer" }}>Log dose</button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {meds.length > 0 ? (
                <button type="button" onClick={() => onNavigateTab?.("medications")} style={{ width: "100%", marginTop: 10, padding: 12, borderRadius: 12, border: "none", background: "rgba(219,234,254,.6)", color: "#1d4ed8", fontSize: 12, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 4 }}>
                  View all medications <ChevronRight size={16} />
                </button>
              ) : null}
            </div>
          </section>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ background: "#fff", border: "1px solid rgba(15,23,42,.06)", borderRadius: 16, padding: 16, boxShadow: cardSh }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}><div style={{ width: 32, height: 32, borderRadius: 999, background: "rgba(37,99,235,.1)", display: "flex", alignItems: "center", justifyContent: "center" }}><Bell size={15} color="#2563eb" /></div><span style={{ fontSize: 13, fontWeight: 600, color: "#0f172a" }}>Next Reminder</span></div>
                {meds.filter((m) => !m.taken).length > 0 ? <span style={{ padding: "2px 8px", borderRadius: 99, background: "rgba(124,58,237,.12)", color: "#5b21b6", fontSize: 9, fontWeight: 600 }}>in {nextDoseHero.countdown}</span> : null}
              </div>
              {meds.filter((m) => !m.taken).length ? <><p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#0f172a" }}>{nextDoseHero.line.split(",")[0] || "—"}</p><p style={{ margin: "4px 0 0", fontSize: 12, color: "#64748b" }}>{nextDoseHero.sched}</p></> : <p style={{ margin: 0, fontSize: 12, color: "#059669", fontWeight: 600 }}>You&apos;re all caught up for today.</p>}
            </div>
            <button type="button" onClick={() => onNavigateTab?.("appointments")} style={{ ...{ background: "#fff", border: "1px solid rgba(15,23,42,.06)", borderRadius: 16, padding: 16, boxShadow: cardSh, textAlign: "left", fontFamily: "inherit", cursor: "pointer" } }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}><div style={{ width: 32, height: 32, borderRadius: 999, background: "rgba(16,185,129,.12)", display: "flex", alignItems: "center", justifyContent: "center" }}><Calendar size={15} color="#16a34a" /></div><span style={{ fontSize: 13, fontWeight: 600, color: "#0f172a" }}>Upcoming Appointment</span></div>
                {nextAppt && daysToAppt != null ? <span style={{ padding: "2px 8px", borderRadius: 99, background: "rgba(16,185,129,.12)", color: "#047857", fontSize: 9, fontWeight: 600 }}>In {daysToAppt} day{daysToAppt === 1 ? "" : "s"}</span> : null}
              </div>
              <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#16a34a" }}>{apptLabel}</p>
              {apptSubline ? <p style={{ margin: "6px 0 0", fontSize: 12, color: "#64748b", fontWeight: 500 }}>{apptSubline}</p> : null}
            </button>
            <div style={{ background: "#fff", border: "1px solid rgba(15,23,42,.06)", borderRadius: 16, padding: 16, boxShadow: cardSh, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}><div style={{ width: 32, height: 32, borderRadius: 999, background: "rgba(124,58,237,.1)", display: "flex", alignItems: "center", justifyContent: "center" }}><Clock size={15} color="#7c3aed" strokeWidth={2} /></div><div><p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "#0f172a" }}>Refills</p><p style={{ margin: "2px 0 0", fontSize: 11, color: "#64748b" }}>{refillsDue === 0 ? "No refills needed" : `${refillsDue} medication${refillsDue === 1 ? "" : "s"} due for refill`}</p></div></div>
              <button type="button" onClick={() => onNavigateTab?.("prescriptions")} style={{ padding: "4px 12px", borderRadius: 8, border: "1px solid #2563eb", background: "#fff", color: "#2563eb", fontSize: 11, fontWeight: 600, cursor: "pointer" }}>View</button>
            </div>
          </div>
        </div>

        <section style={{ background: "#fff", border: "1px solid rgba(15,23,42,.06)", borderRadius: 20, padding: isMob ? 18 : 24, boxShadow: cardSh }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 18 }}>
            <BarChart2 size={20} color="#1d4ed8" />
            <h2 style={{ margin: 0, fontSize: 13, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: "#1e3a8a" }}>Weekly progress</h2>
          </div>
          <div style={{ display: isMob ? "flex" : "grid", flexDirection: isMob ? "column" : undefined, gridTemplateColumns: isMob ? undefined : "minmax(0,1.2fr) minmax(200px,0.8fr) minmax(0,1fr)", gap: 24, alignItems: isMob ? "stretch" : "center" }}>
            <div>
              <p style={{ margin: "0 0 10px", fontSize: 11, color: "#64748b", fontWeight: 500 }}>Daily intake</p>
              <div style={{ display: "flex", gap: 6, alignItems: "flex-end", minHeight: 80, justifyContent: "space-between" }}>
                {weekBars.rows.map((wd) => {
                  const hPx = wd.isFuture ? 8 : 12 + Math.round((wd.p / 100) * 40);
                  const fill = wd.isFuture ? "#e5e7eb" : wd.p >= 100 ? "#10b981" : wd.p > 0 ? "#f59e0b" : "#9ca3af";
                  return (
                    <div key={wd.key} style={{ flex: 1, maxWidth: 40, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                      <div style={{ width: 10, minHeight: 8, height: hPx, borderRadius: 6, background: fill }} />
                      <span style={{ fontSize: 9, color: wd.isToday ? "#2563eb" : "#94a3b8", fontWeight: wd.isToday ? 700 : 500 }}>{wd.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "center" }}>
              <div style={{ textAlign: "center" }}>
                <Ring size={isMob ? 100 : 120} stroke={6} color={weekRingCol} trackColor="#e2e8f0" pct={Math.min(100, weekBars.wAvg)}>
                  <div><span style={{ fontSize: 30, fontWeight: 700, color: "#0f172a" }}>{weekBars.wAvg}</span><span style={{ fontSize: 16, color: "#64748b" }}>%</span></div>
                </Ring>
                <p style={{ margin: "8px 0 0", fontSize: 12, fontWeight: 600, color: "#334155" }}>Adherence this week</p>
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 600, color: "#0f172a" }}><Flame size={18} color="#f59e0b" />{streak} day streak</p>
              {vsLastWeek != null ? (
                <p style={{ margin: 0, display: "flex", alignItems: "center", gap: 4, fontSize: 13, fontWeight: 600, color: vsLastWeek >= 0 ? "#059669" : "#b91c1c" }}>
                  <ArrowUp size={16} style={{ transform: vsLastWeek < 0 ? "rotate(180deg)" : "none" }} />
                  {vsLastWeek >= 0 ? "+" : ""}{vsLastWeek}% vs last week
                </p>
              ) : null}
              {bestDay && bestDay.p > 0 ? (
                <p style={{ margin: 0, fontSize: 12, fontWeight: 500, color: "#64748b" }}>Best day: {bestDay.label} ({bestDay.p}%)</p>
              ) : null}
            </div>
          </div>
          <div style={{ marginTop: 20, padding: 14, borderRadius: 12, display: "flex", gap: 12, alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", background: "linear-gradient(90deg, rgba(219,234,254,.5), rgba(248,250,252,.8))", border: "1px solid rgba(37,99,235,.1)" }}>
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flex: 1, minWidth: 200 }}>
              <Heart size={20} color="#2563eb" style={{ flexShrink: 0, marginTop: 1 }} fill="rgba(37,99,235,.12)" />
              <p style={{ margin: 0, fontSize: 13, color: "#334155", lineHeight: 1.5 }}><span style={{ fontWeight: 700, color: "#1d4ed8" }}>Health tip: </span>{tip}</p>
            </div>
            <button type="button" onClick={() => onNavigateTab?.("analytics")} style={{ flexShrink: 0, border: "none", background: "none", color: "#2563eb", fontSize: 12, fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 2, padding: 0, fontFamily: "inherit" }}>Learn more <ChevronRight size={16} /></button>
          </div>
        </section>

        {(notifications.length > 0 || careTeam.length > 0) && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
            {notifications.length > 0 ? <button type="button" onClick={openNotifModal} style={{ padding: "8px 14px", borderRadius: 10, border: "1px solid #e2e8f0", background: "#fff", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "#0f172a" }}>Notifications ({notifications.length})</button> : null}
            {careTeam.length > 0 ? <button type="button" onClick={openCareTeamModal} style={{ padding: "8px 14px", borderRadius: 10, border: "1px solid #e2e8f0", background: "#fff", cursor: "pointer", fontSize: 12, fontWeight: 600, color: "#0f172a", display: "inline-flex", alignItems: "center", gap: 6 }}><Stethoscope size={14} color="#2563eb" /> My care team</button> : null}
          </div>
        )}
      </div>

      {/* Detail modal */}
      <AnimatePresence>
        {modal && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setModal(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", zIndex: 80, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <motion.div initial={{ y: 20, opacity: 0, scale: .97 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 16, opacity: 0 }} transition={{ type: "spring", damping: 26, stiffness: 300 }} onClick={e => e.stopPropagation()} style={{ background: "var(--bg)", borderRadius: 20, width: "100%", maxWidth: 520, maxHeight: "85vh", display: "flex", flexDirection: "column", border: "1px solid var(--b1)", boxShadow: "0 20px 60px rgba(0,0,0,.2)" }}>
              <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--b1)", display: "flex", alignItems: "center", justifyContent: "space-between", flexShrink: 0 }}>
                <h3 style={{ color: t1, fontSize: 16, fontWeight: 700, margin: 0 }}>{modal.title}</h3>
                <button onClick={() => setModal(null)} style={{ width: 30, height: 30, borderRadius: 9, border: "1px solid var(--b1)", background: "var(--s2)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: t3 }}><X size={13} /></button>
              </div>
              <div style={{ flex: 1, overflowY: "auto", padding: "14px 16px" }}>
                {modal.content}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Drug Info Modal */}
      <AnimatePresence>
        {drugInfo && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrugInfo(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 90, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <motion.div initial={{ y: 24, opacity: 0, scale: .97 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 16, opacity: 0 }} transition={{ type: "spring", damping: 26, stiffness: 300 }} onClick={e => e.stopPropagation()} style={{ background: "var(--bg)", borderRadius: 20, width: "100%", maxWidth: 560, maxHeight: "88vh", display: "flex", flexDirection: "column", border: "1px solid var(--b1)", boxShadow: "0 24px 64px rgba(0,0,0,.22)" }}>
              <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--b1)", display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                <div style={{ width: 38, height: 38, borderRadius: 11, background: "var(--pd)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}><Info size={16} color="var(--p)" /></div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <h3 style={{ color: t1, fontSize: 16, fontWeight: 700, margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{drugInfo.med.name}</h3>
                  <p style={{ color: t3, fontSize: 12, margin: 0 }}>{drugInfo.med.dosage} · Drug Information</p>
                </div>
                <button onClick={() => setDrugInfo(null)} style={{ width: 30, height: 30, borderRadius: 9, border: "1px solid var(--b1)", background: "var(--s2)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: t3, flexShrink: 0 }}><X size={13} /></button>
              </div>
              <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
                {drugInfo.loading && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, padding: "40px 0", color: t3 }}>
                    <Loader2 size={18} style={{ animation: "spin360 .7s linear infinite" }} />
                    <span style={{ fontSize: 13 }}>Looking up drug information…</span>
                  </div>
                )}
                {!drugInfo.loading && !drugInfo.data && (
                  <div style={{ textAlign: "center", padding: "32px 0" }}>
                    <AlertTriangle size={28} color={t3} style={{ opacity: .3, margin: "0 auto 12px", display: "block" }} />
                    <p style={{ color: t2, fontSize: 14, fontWeight: 600, marginBottom: 6 }}>No information found</p>
                    <p style={{ color: t3, fontSize: 13 }}>Drug information for "{drugInfo.med.name}" is not available in our database. Please consult your pharmacist or prescribing doctor.</p>
                  </div>
                )}
                {!drugInfo.loading && drugInfo.data && (() => {
                  const d = drugInfo.data;
                  const sections = [
                    { icon: Shield, color: "var(--ro)", bg: "rgba(185,28,28,.06)", border: "rgba(185,28,28,.18)", title: "Warnings", content: d.warnings?.[0] || d.boxed_warning?.[0] },
                    { icon: AlertTriangle, color: "var(--am)", bg: "rgba(217,119,6,.06)", border: "rgba(217,119,6,.18)", title: "Side Effects", content: d.adverse_reactions?.[0] },
                    { icon: Info, color: "var(--p)", bg: "rgba(37,99,235,.05)", border: "rgba(37,99,235,.18)", title: "Indications & Usage", content: d.indications_and_usage?.[0] },
                    { icon: Pill, color: "var(--tl)", bg: "rgba(8,145,178,.06)", border: "rgba(8,145,178,.18)", title: "Dosage & Administration", content: d.dosage_and_administration?.[0] },
                    { icon: AlertCircle, color: "var(--ro)", bg: "rgba(185,28,28,.04)", border: "rgba(185,28,28,.14)", title: "Contraindications", content: d.contraindications?.[0] },
                    { icon: Info, color: t2, bg: "var(--s2)", border: "var(--b1)", title: "Drug Interactions", content: d.drug_interactions?.[0] },
                    { icon: Info, color: t2, bg: "var(--s2)", border: "var(--b1)", title: "Pregnancy & Nursing", content: d.pregnancy?.[0] || d.nursing_mothers?.[0] },
                  ].filter(s => s.content);
                  return sections.map(({ icon: Icon, color, bg, border, title, content }) => (
                    <div key={title} style={{ borderRadius: 14, border: `1px solid ${border}`, background: bg, overflow: "hidden" }}>
                      <div style={{ padding: "12px 16px", display: "flex", alignItems: "center", gap: 8 }}>
                        <Icon size={14} color={color} style={{ flexShrink: 0 }} />
                        <span style={{ color, fontSize: 12.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".06em" }}>{title}</span>
                      </div>
                      <div style={{ padding: "0 16px 14px" }}>
                        <p style={{ color: t1, fontSize: 13.5, lineHeight: 1.8, margin: 0, whiteSpace: "pre-wrap" }}>
                          {content.replace(/^\d+\s+[A-Z\s&]+\n?/, "").trim()}
                        </p>
                      </div>
                    </div>
                  ));
                })()}
                <p style={{ color: t3, fontSize: 11, textAlign: "center", marginTop: 4 }}>Source: FDA Drug Label Database · Always follow your doctor's instructions.</p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
