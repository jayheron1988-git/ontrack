import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  AppState,
  Dimensions,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Svg, { Circle, Path, Rect, Text as SvgText } from "react-native-svg";
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import * as Notifications from "expo-notifications";
import DateTimePicker from "@react-native-community/datetimepicker";

// ---------------- constants ----------------
const STORE_KEY = "ontrack.v2";
const GRID_DAYS = 365;
const NOTE_LIMIT = 80;
const SLOT_COLORS = ["#22C55E", "#F97316", "#3B82F6", "#A855F7"];
const DEFAULT_LABELS = ["Diet", "Fitness", "Social", "Self care"];
const LIBRARY = [
  "Diet", "Fitness", "Social", "Self care", "Sleep", "Reading", "Meditation",
  "No spend", "Water", "Journal", "Screen free", "Study", "Stretch", "Tidy",
];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type Checks = boolean[];
type Reminder = { on: boolean; h: number; m: number };
type AppData = {
  days: Record<string, Checks>;
  notes: Record<string, string>;
  labels: string[];
  enabled: boolean[];
  reminder: Reminder;
  theme: "light" | "dark";
  startDate: string;
  onTrackRule: "any" | "1" | "2" | "3" | "perfect";
};

const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const fmtKey = (d: Date) => keyOf(d.getFullYear(), d.getMonth(), d.getDate());
function dateFromKey(k: string) {
  return new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10)));
}
function fmtLong(d: Date) {
  return `${DOW[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
function timeLabel(h: number, m: number) {
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${h < 12 ? "am" : "pm"}`;
}

function defaultData(): AppData {
  return {
    days: {},
    notes: {},
    labels: [...DEFAULT_LABELS],
    enabled: [true, true, true, true],
    reminder: { on: false, h: 20, m: 0 },
    theme: "light",
    startDate: fmtKey(new Date()),
    onTrackRule: "1",
  };
}

// DEMO MODE: set to true only to take pretty store screenshots, then set back to false.
// It fills the app with a plausible 60-day history and never touches your saved data.
const DEMO = false;

function seedDemo(): AppData {
  const today = new Date();
  // the demo year runs 1st Jan to today: a nearly complete, beautiful first year
  const start = new Date(today.getFullYear(), 0, 1);
  const total = Math.max(0, Math.round(
    (new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - start.getTime()) / 86400000
  ));
  const dayAt = (i: number) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
  const d: AppData = { ...defaultData(), startDate: fmtKey(start) };
  for (let i = 0; i <= total; i++) {
    const k = fmtKey(dayAt(i));
    const r = (i * 137 + 41) % 100;
    if (i >= total - 11) d.days[k] = [true, true, true, true];
    else if (r < 70) d.days[k] = [true, true, true, true];
    else if (r < 82) d.days[k] = [true, false, true, false];
    else if (r < 90) d.days[k] = [false, true, false, true];
  }
  d.notes[fmtKey(dayAt(total))] = "Ran 5k before work";
  d.notes[fmtKey(dayAt(total - 7))] = "No screens after 9pm";
  d.notes[fmtKey(dayAt(total - 30))] = "First full week all green";
  d.notes[fmtKey(dayAt(total - 90))] = "Cooked, didn't order in";
  d.notes[fmtKey(dayAt(total - 160))] = "Long walk with J";
  d.reminder = { on: true, h: 20, m: 0 };
  return d;
}

const WEDGE_CACHE: Record<string, string> = {};
function wedgePath(cx: number, cy: number, r: number, i: number, n: number) {
  const key = `${cx}|${cy}|${r}|${i}|${n}`;
  if (WEDGE_CACHE[key]) return WEDGE_CACHE[key];
  const a1 = ((-90 + (i * 360) / n) * Math.PI) / 180;
  const a2 = ((-90 + ((i + 1) * 360) / n) * Math.PI) / 180;
  const x1 = cx + r * Math.cos(a1);
  const y1 = cy + r * Math.sin(a1);
  const x2 = cx + r * Math.cos(a2);
  const y2 = cy + r * Math.sin(a2);
  const large = 360 / n > 180 ? 1 : 0;
  const d = `M${cx},${cy} L${x1.toFixed(2)},${y1.toFixed(2)} A${r},${r} 0 ${large} 1 ${x2.toFixed(2)},${y2.toFixed(2)} Z`;
  WEDGE_CACHE[key] = d;
  return d;
}

const SCREEN_W = Dimensions.get("window").width;
const CELL = Math.floor((SCREEN_W - 24 - 27) / 10);
const ROW_H = CELL + 3;
const DIV_H = 32;

// ---------------- palettes ----------------
const PAL = {
  light: {
    bg: "#FAFAF9", card: "#FFFFFF", cardBorder: "#F1F2F4", text: "#0F172A", sub: "#94A3B8",
    faint: "#AEB4BC", chipBorder: "#E2E8F0", chipText: "#334155", chipActiveBg: "#0F172A", chipActiveText: "#FFFFFF",
    inputBorder: "#E2E8F0", fabBg: "#0F172A", fabText: "#FFFFFF", pillBg: "#FFF7ED", pillText: "#EA580C",
    gearBg: "#F1F2F4", gearText: "#334155", sheet: "#FFFFFF", handle: "#E2E8F0", backdrop: "rgba(0,0,0,0.35)",
    retroBg: "#EFF6FF", retroText: "#1D4ED8", dangerBorder: "#FECACA", dangerText: "#DC2626",
    toastBg: "#0F172A", toastText: "#FFFFFF", monthName: "#334155",
    wedgeOff: "#E9EDF0", future: "#F1F2F4", numEmpty: "#AEB4BC", gap: "#FFFFFF",
  },
  dark: {
    bg: "#0B1220", card: "#121D30", cardBorder: "#1E293B", text: "#F1F5F9", sub: "#7C8BA1",
    faint: "#64748B", chipBorder: "#334155", chipText: "#CBD5E1", chipActiveBg: "#F1F5F9", chipActiveText: "#0F172A",
    inputBorder: "#334155", fabBg: "#F1F5F9", fabText: "#0F172A", pillBg: "#3B2410", pillText: "#FB923C",
    gearBg: "#1E293B", gearText: "#CBD5E1", sheet: "#0F1B2D", handle: "#334155", backdrop: "rgba(0,0,0,0.5)",
    retroBg: "rgba(59,130,246,0.14)", retroText: "#93C5FD", dangerBorder: "#7F1D1D", dangerText: "#FCA5A5",
    toastBg: "#F1F5F9", toastText: "#0F172A", monthName: "#E2E8F0",
    wedgeOff: "#1E293B", future: "#16202E", numEmpty: "#64748B", gap: "#0B1220",
  },
};

function makeStyles(P: typeof PAL.light) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: P.bg },
    header: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 },
    headerTop: { flexDirection: "row", alignItems: "center", marginBottom: 10 },
    title: { fontSize: 22, fontWeight: "700", color: P.text, letterSpacing: -0.3 },
    subtitle: { fontSize: 11, color: P.sub, marginTop: 1 },
    streakPill: { backgroundColor: P.pillBg, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginRight: 6 },
    streakText: { color: P.pillText, fontWeight: "700", fontSize: 13 },
    gearBtn: { padding: 10, borderRadius: 999, backgroundColor: P.gearBg },
    statsRow: { flexDirection: "row", gap: 8, marginBottom: 8 },
    statCard: {
      flex: 1, backgroundColor: P.card, borderRadius: 16, borderWidth: 1, borderColor: P.cardBorder,
      alignItems: "center", paddingVertical: 10,
    },
    statValue: { fontSize: 20, fontWeight: "700", color: P.text },
    statLabel: { fontSize: 9, color: P.sub, letterSpacing: 1, marginTop: 2, fontWeight: "600" },
    legend: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    legendChip: {
      flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: P.card,
      borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4,
    },
    legendChipOff: { backgroundColor: "transparent" },
    legendText: { fontSize: 12, fontWeight: "500", color: P.chipText },
    legendTextOff: { color: P.sub },
    selectAllChip: { borderWidth: 1, borderStyle: "dashed", borderColor: P.chipBorder, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
    selectAllText: { fontSize: 12, fontWeight: "600", color: P.chipText },
    hint: { fontSize: 12, color: P.sub, marginTop: 8, fontStyle: "italic" },
    banner: { backgroundColor: P.card, borderWidth: 1, borderColor: P.cardBorder, borderRadius: 16, padding: 12, marginTop: 10 },
    bannerTitle: { fontSize: 13, fontWeight: "700", color: P.text },
    bannerText: { fontSize: 11, color: P.sub, marginTop: 2 },
    monthRow: { flexDirection: "row", alignItems: "baseline", gap: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 2, height: DIV_H },
    monthName: { fontSize: 11, fontWeight: "800", color: P.monthName, letterSpacing: 1.2 },
    monthStats: { fontSize: 10, color: P.sub },
    gridRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, marginBottom: 3, height: ROW_H },
    fab: {
      position: "absolute", bottom: 24, alignSelf: "center", backgroundColor: P.fabBg,
      paddingHorizontal: 16, paddingVertical: 10, borderRadius: 999, shadowColor: "#000",
      shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6,
    },
    fabText: { color: P.fabText, fontSize: 12, fontWeight: "700" },
    toast: {
      position: "absolute", bottom: 84, alignSelf: "center", backgroundColor: P.toastBg,
      paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, maxWidth: "86%",
    },
    toastText: { color: P.toastText, fontSize: 12, fontWeight: "600", textAlign: "center" },
    backdrop: { flex: 1, backgroundColor: P.backdrop },
    sheetWrap: { flex: 1, justifyContent: "flex-end" },
    backdropAbs: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: P.backdrop },
    previewWrap: { alignItems: "center", marginVertical: 12 },
    pillCard: { alignSelf: "flex-end", backgroundColor: P.pillBg, borderWidth: 1, borderColor: P.pillText + "40", borderRadius: 14, padding: 12, marginBottom: 10 },
    pillCardTitle: { fontSize: 10, fontWeight: "800", color: P.pillText, letterSpacing: 1, marginBottom: 3 },
    pillCardText: { fontSize: 12, color: P.text, lineHeight: 17 },
    sheet: { backgroundColor: P.sheet, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 10 },
    sheetHandle: { alignSelf: "center", width: 40, height: 4, borderRadius: 999, backgroundColor: P.handle, marginBottom: 14 },
    sheetTitleRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
    sheetTitle: { fontSize: 18, fontWeight: "700", color: P.text },
    doneHeaderText: { fontSize: 15, fontWeight: "700", color: P.chipText },
    sheetSub: { fontSize: 12, color: P.sub, marginBottom: 14 },
    retroBanner: { backgroundColor: P.retroBg, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 10 },
    retroBannerText: { color: P.retroText, fontSize: 12, fontWeight: "500" },
    goalRow: {
      flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: P.chipBorder,
      borderRadius: 16, padding: 14, marginBottom: 8, backgroundColor: P.card,
    },
    goalName: { fontSize: 15, fontWeight: "600", color: P.text },
    goalKind: { fontSize: 9, color: P.sub, letterSpacing: 1, fontWeight: "600", marginTop: 1 },
    toggleCircle: { width: 28, height: 28, borderRadius: 999, borderWidth: 2, borderColor: P.chipBorder, alignItems: "center", justifyContent: "center" },
    doneBtn: { backgroundColor: P.chipActiveBg, borderRadius: 16, paddingVertical: 14, marginTop: 8 },
    doneText: { color: P.chipActiveText, textAlign: "center", fontWeight: "700", fontSize: 15 },
    noteRow: { flexDirection: "row", alignItems: "center", paddingVertical: 10, marginTop: 2 },
    noteRowText: { fontSize: 12, color: P.sub, fontWeight: "500" },
    noteInput: {
      borderWidth: 1, borderColor: P.inputBorder, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8,
      fontSize: 14, color: P.text, marginBottom: 6, minHeight: 64, textAlignVertical: "top",
    },
    noteMeta: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
    noteRemove: { fontSize: 12, fontWeight: "600", color: P.dangerText, paddingVertical: 4 },
    noteCount: { fontSize: 10, color: P.sub },
    sectionLabel: { fontSize: 11, fontWeight: "800", color: P.sub, letterSpacing: 1.2, marginBottom: 8 },
    slotCard: { borderWidth: 1, borderColor: P.chipBorder, borderRadius: 16, padding: 14, marginBottom: 8, backgroundColor: P.card },
    slotRow: { flexDirection: "row", alignItems: "center" },
    smallBtn: { backgroundColor: P.gearBg, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
    smallBtnText: { fontSize: 12, fontWeight: "700", color: P.gearText },
    picker: { marginTop: 12, borderTopWidth: 1, borderTopColor: P.cardBorder, paddingTop: 12 },
    chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 10 },
    chip: { borderWidth: 1, borderColor: P.chipBorder, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
    chipActive: { backgroundColor: P.chipActiveBg, borderColor: P.chipActiveBg },
    chipText: { fontSize: 12, fontWeight: "600", color: P.chipText },
    chipTextActive: { color: P.chipActiveText },
    customRow: { flexDirection: "row", gap: 8 },
    input: {
      borderWidth: 1, borderColor: P.inputBorder, borderRadius: 12, paddingHorizontal: 12,
      paddingVertical: 8, fontSize: 14, color: P.text,
    },
    saveBtn: { backgroundColor: P.chipActiveBg, borderRadius: 12, paddingHorizontal: 16, justifyContent: "center" },
    saveBtnText: { color: P.chipActiveText, fontSize: 12, fontWeight: "700" },
    offLink: { fontSize: 12, fontWeight: "600", color: P.sub, marginTop: 10, textDecorationLine: "underline" },
    pickerNote: { fontSize: 10, color: P.sub, marginTop: 8 },
    privacyText: { fontSize: 12, color: P.sub, lineHeight: 18 },
    dangerBtn: { marginTop: 12, borderWidth: 1, borderColor: P.dangerBorder, borderRadius: 12, paddingVertical: 10, alignItems: "center" },
    dangerBtnText: { color: P.dangerText, fontSize: 13, fontWeight: "700" },
    dangerTitle: { fontSize: 15, fontWeight: "700", color: P.dangerText, marginBottom: 6 },
    restartWarn: { fontSize: 12, color: P.sub, lineHeight: 18, marginBottom: 12 },
    dateRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 },
    footerNote: { fontSize: 10, color: P.faint, textAlign: "center", marginTop: 16 },
    valueText: { fontSize: 12, fontWeight: "600", color: P.gearText },
  });
}

// ---------------- day circle ----------------
function DayCircle({ checks, active, future, isToday, isRetro, hasNote, dayNum, dark, size = CELL }: {
  checks?: Checks; active: number[]; future: boolean; isToday: boolean; isRetro: boolean; hasNote: boolean; dayNum: number; dark: boolean; size?: number;
}) {
  const P = dark ? PAL.dark : PAL.light;
  const n = active.length;
  const anyChecked = !!checks && active.some((s) => checks[s]);
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      {future ? (
        <Circle cx={22} cy={22} r={17} fill={P.future} />
      ) : n === 1 ? (
        <Circle cx={22} cy={22} r={17} fill={checks && checks[active[0]] ? SLOT_COLORS[active[0]] : P.wedgeOff} stroke={P.gap} strokeWidth={1.6} />
      ) : (
        active.map((s, i) => (
          <Path key={s} d={wedgePath(22, 22, 17, i, n)} fill={checks && checks[s] ? SLOT_COLORS[s] : P.wedgeOff} stroke={P.gap} strokeWidth={1.6} />
        ))
      )}
      <SvgText x="22" y="25.4" textAnchor="middle" fontSize="10" fontWeight="600"
        fill={future || !anyChecked ? P.numEmpty : "#FFFFFF"}
        stroke={anyChecked ? "rgba(15,23,42,0.25)" : "none"} strokeWidth={2.2} paintOrder="stroke">
        {String(dayNum)}
      </SvgText>
      {isToday && <Circle cx={22} cy={22} r={20.5} fill="none" stroke={dark ? "#F1F5F9" : "#0F172A"} strokeWidth={1.7} />}
      {isRetro && <Circle cx={22} cy={22} r={20.5} fill="none" stroke="#3B82F6" strokeWidth={1.7} strokeDasharray="3 3.5" />}
      {hasNote && <Circle cx={34.5} cy={9.5} r={4.2} fill="#EF4444" stroke={P.gap} strokeWidth={1.6} />}
    </Svg>
  );
}

// a single day cell, memoised so a tap only redraws the circle that changed
const GridCell = React.memo(
  function GridCell({ k, dayNum, future, isToday, isRetro, hasNote, checksKey, activeKey, dark, onOpen }: any) {
    const active = activeKey ? activeKey.split("").map(Number) : [];
    const checks = checksKey ? checksKey.split("").map((ch) => ch === "1") : undefined;
    return (
      <Pressable
        onPress={() => onOpen(k, dateFromKey(k))}
        style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.88 : 1 }] })}
      >
        <DayCircle checks={checks} active={active} future={future} isToday={isToday} isRetro={isRetro} hasNote={hasNote} dayNum={dayNum} dark={dark} />
      </Pressable>
    );
  },
  (prev: any, next: any) =>
    prev.k === next.k &&
    prev.dayNum === next.dayNum &&
    prev.future === next.future &&
    prev.isToday === next.isToday &&
    prev.isRetro === next.isRetro &&
    prev.hasNote === next.hasNote &&
    prev.checksKey === next.checksKey &&
    prev.activeKey === next.activeKey &&
    prev.dark === next.dark
);

function SlotIcon({ slot, wedgeIndex, n, size = 24, dark }: { slot: number; wedgeIndex: number; n: number; size?: number; dark: boolean }) {
  const P = dark ? PAL.dark : PAL.light;
  return (
    <Svg width={size} height={size} viewBox="0 0 28 28">
      {wedgeIndex === -1 ? (
        <Circle cx={14} cy={14} r={12} fill="none" stroke={P.faint} strokeWidth={1.5} strokeDasharray="3 2.5" />
      ) : n === 1 ? (
        <Circle cx={14} cy={14} r={12.5} fill={SLOT_COLORS[slot]} stroke={P.gap} strokeWidth={1.5} />
      ) : (
        <Path d={wedgePath(14, 14, 12.5, wedgeIndex, n)} fill={SLOT_COLORS[slot]} stroke={P.gap} strokeWidth={1.5} />
      )}
    </Svg>
  );
}

// virtualised year grid
function FlatListWrapper({ listRef, rows, renderItem, layout, onViewableItemsChanged, viewabilityConfig }: any) {
  return (
    <FlatList
      ref={listRef}
      data={rows}
      renderItem={renderItem}
      keyExtractor={(item: any, i: number) => (item.type === "month" ? "m" + item.m + "-" + item.y + "-" + i : "r" + i)}
      getItemLayout={(_d: any, index: number) => ({ length: layout.lens[index], offset: layout.offs[index], index })}
      initialNumToRender={24}
      maxToRenderPerBatch={24}
      windowSize={9}
      showsVerticalScrollIndicator={false}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={viewabilityConfig}
      contentContainerStyle={{ paddingBottom: 120 }}
    />
  );
}

// ---------------- check-in sheet ----------------
function CheckSheet(props: any) {
  const { sheetKey, days, notes, labels, active, dark, readOnly, st, P, insets, retroOpen, retroKey, isPerfect, onToggle, onSetNote, onClose, onDone } = props;
  const n = active.length;
  const sheetDate = dateFromKey(sheetKey);
  const [noteOpen, setNoteOpen] = useState(!!(notes[sheetKey] && notes[sheetKey].trim()));
  const note = notes[sheetKey] || "";
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={st.sheetWrap}>
        <Pressable style={st.backdropAbs} onPress={onClose} />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "flex-end" }} pointerEvents="box-none">
          <View style={[st.sheet, { paddingBottom: 28 + Math.max(insets.bottom, 16) }]}>
            <View style={st.sheetHandle} />
            <View style={st.sheetTitleRow}>
              <Text style={st.sheetTitle}>
                {fmtLong(sheetDate)}
                {retroOpen && sheetKey === retroKey ? "  ·  yesterday" : ""}
              </Text>
              <Pressable onPress={onClose} hitSlop={8}>
                <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={P.sub} strokeWidth={2.2} strokeLinecap="round">
                  <Path d="M6 6l12 12M18 6L6 18" />
                </Svg>
              </Pressable>
            </View>
            {retroOpen && sheetKey === retroKey ? (
              <View style={st.retroBanner}>
                <Text style={st.retroBannerText}>Open until midday today, then it seals forever. Keep your streaks honest.</Text>
              </View>
            ) : null}
            <Text style={st.sheetSub}>{readOnly ? "This day is sealed. Look back anytime — but nothing here can be changed." : "Tap what you actually did. Nothing to check? Tap Done. Empty is honest."}</Text>
            <View style={st.previewWrap}>
              <DayCircle
                checks={days[sheetKey]}
                active={active}
                future={false}
                isToday={false}
                isRetro={false}
                hasNote={!!note.trim()}
                dayNum={sheetDate.getDate()}
                dark={dark}
                size={CELL * 2}
              />
            </View>
            <View>
              {active.map((s: number, i: number) => {
                const checked = !!days[sheetKey]?.[s];
                return (
                  <Pressable
                    key={s}
                    disabled={readOnly}
                    onPress={() => onToggle(sheetKey, s)}
                    style={[st.goalRow, checked ? { backgroundColor: SLOT_COLORS[s] + "14", borderColor: SLOT_COLORS[s] + "55" } : undefined]}
                  >
                    <Svg width={26} height={26} viewBox="0 0 28 28">
                      {n === 1 ? (
                        <Circle cx={14} cy={14} r={13} fill={SLOT_COLORS[s]} stroke={P.gap} strokeWidth={1.5} />
                      ) : (
                        <>
                          <Path d={wedgePath(14, 14, 13, i, n)} fill={SLOT_COLORS[s]} stroke={P.gap} strokeWidth={1.5} />
                          <Path d={wedgePath(14, 14, 13, (i + 1) % n, n)} fill={P.wedgeOff} stroke={P.gap} strokeWidth={1.5} />
                        </>
                      )}
                    </Svg>
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={st.goalName}>{labels[s]}</Text>
                    </View>
                    <View
                      style={[
                        st.toggleCircle,
                        checked ? { backgroundColor: SLOT_COLORS[s], borderColor: SLOT_COLORS[s] } : undefined,
                      ]}
                    >
                      {checked ? (
                        <Svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round">
                          <Path d="M5 13l4 4L19 7" />
                        </Svg>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {/* optional note */}
            {readOnly ? (
              note ? (
                <View>
                  <Text style={st.noteRowText}>Note</Text>
                  <View style={st.noteInput}>
                    <Text style={{ fontSize: 14, color: P.text }}>{note}</Text>
                  </View>
                </View>
              ) : null
            ) : (
              <Pressable onPress={() => setNoteOpen(!noteOpen)} style={st.noteRow}>
                <Text style={st.noteRowText}>
                  {noteOpen
                    ? "Note"
                    : note
                    ? `Note: ${note.slice(0, 40)}${note.length > 40 ? "…" : ""}`
                    : "Add a note (optional)"}
                </Text>
              </Pressable>
            )}
            {!readOnly && noteOpen ? (
              <View>
                <TextInput
                  value={note}
                  onChangeText={(t) => onSetNote(sheetKey, t)}
                  placeholder="80 characters, just for you"
                  maxLength={NOTE_LIMIT}
                  multiline
                  style={st.noteInput}
                  placeholderTextColor={P.sub}
                />
                <View style={st.noteMeta}>
                  {note ? (
                    <Pressable onPress={() => onSetNote(sheetKey, "")}>
                      <Text style={st.noteRemove}>Remove note</Text>
                    </Pressable>
                  ) : (
                    <View />
                  )}
                  <Text style={st.noteCount}>{`${note.length}/${NOTE_LIMIT}`}</Text>
                </View>
              </View>
            ) : null}

            <Pressable
              style={({ pressed }) => [st.doneBtn, { opacity: pressed ? 0.9 : 1 }, readOnly ? { backgroundColor: "transparent", borderWidth: 1, borderColor: P.chipBorder } : null]}
              onPress={() => (readOnly ? onClose() : onDone(sheetKey))}
            >
              <Text style={[st.doneText, readOnly ? { color: P.sub } : null]}>{readOnly ? "Sealed" : isPerfect(sheetKey) ? "Perfect day ✓" : "Done"}</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// ---------------- settings sheet ----------------
function SettingsSheet(props: any) {
  const {
    labels, enabled, active, reminder, onTrackRule, theme, startDate,
    insets,
    onSetSlot, onSetStartDate, onDoRestart, onSetReminder, onDisableReminder,
    onEraseAll, onApplyTheme, onSetRule, onClose,
  } = props;
  const n = active.length;
  const [pickSlot, setPickSlot] = useState<number | null>(null);
  const [customText, setCustomText] = useState("");
  const [restartOpen, setRestartOpen] = useState(false);
  const [restartDate, setRestartDate] = useState(new Date());
  const [resetText, setResetText] = useState("");
  // dark mode flips recolour this sheet instantly; the app applies it when you close settings
  const [pendingDark, setPendingDark] = useState(theme === "dark");
  const P = pendingDark ? PAL.dark : PAL.light;
  const st = useMemo(() => makeStyles(P), [pendingDark]);
  const startTimer = useRef<any>(null);
  const timeTimer = useRef<any>(null);
  const debouncedStart = (d: Date) => {
    if (startTimer.current) clearTimeout(startTimer.current);
    startTimer.current = setTimeout(() => onSetStartDate(d), 700);
  };
  const debouncedTime = (d: Date) => {
    if (timeTimer.current) clearTimeout(timeTimer.current);
    timeTimer.current = setTimeout(() => onSetReminder(d.getHours(), d.getMinutes()), 600);
  };
  const close = () => {
    if (pendingDark !== (theme === "dark")) onApplyTheme(pendingDark);
    onClose();
  };

  const startDateObj = dateFromKey(startDate);
  const now = new Date();
  const ruleOptions: { v: string; l: string }[] = [{ v: "any", l: "Any check-in" }];
  for (let k = 1; k < n; k++) ruleOptions.push({ v: String(k), l: `${k}+ goal${k > 1 ? "s" : ""}` });
  ruleOptions.push({ v: "perfect", l: "Perfect days" });

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <View style={st.sheetWrap}>
        <Pressable style={st.backdropAbs} onPress={close} />
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "flex-end" }} pointerEvents="box-none">
          <View style={[st.sheet, { paddingBottom: 20 + Math.max(insets.bottom, 16), maxHeight: "88%" }]}>
            <View style={st.sheetHandle} />
            <View style={st.sheetTitleRow}>
              <Text style={st.sheetTitle}>Settings</Text>
              <Pressable onPress={close} hitSlop={8}>
                <Text style={st.doneHeaderText}>Done</Text>
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* goals */}
              {[0, 1, 2, 3].map((s) => (
                <View key={s} style={st.slotCard}>
                  <View style={st.slotRow}>
                    <SlotIcon slot={s} wedgeIndex={enabled[s] ? active.indexOf(s) : -1} n={n} dark={pendingDark} />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={st.goalName}>{enabled[s] ? labels[s] : "Off"}</Text>
                      <Text style={st.goalKind}>{enabled[s] ? "CHANGE ANYTIME" : "OFF"}</Text>
                    </View>
                    <Pressable onPress={() => setPickSlot(pickSlot === s ? null : s)} style={st.smallBtn}>
                      <Text style={st.smallBtnText}>{pickSlot === s ? "Close" : "Change"}</Text>
                    </Pressable>
                  </View>
                  {pickSlot === s ? (
                    <View style={st.picker}>
                      <View style={st.chipWrap}>
                        {LIBRARY.map((g) => (
                          <Pressable
                            key={g}
                            onPress={() => onSetSlot(s, g)}
                            style={[st.chip, labels[s] === g && enabled[s] ? st.chipActive : null]}
                          >
                            <Text style={[st.chipText, labels[s] === g && enabled[s] ? st.chipTextActive : null]}>{g}</Text>
                          </Pressable>
                        ))}
                      </View>
                      <View style={st.customRow}>
                        <TextInput
                          value={customText}
                          onChangeText={setCustomText}
                          placeholder="Or write your own…"
                          maxLength={16}
                          style={st.input}
                          placeholderTextColor={P.sub}
                        />
                        <Pressable style={st.saveBtn} onPress={() => customText.trim() && onSetSlot(s, customText.trim())}>
                          <Text style={st.saveBtnText}>Save</Text>
                        </Pressable>
                      </View>
                      <Pressable onPress={() => onSetSlot(s, null)}>
                        <Text style={st.offLink}>Turn this slot off instead</Text>
                      </Pressable>
                      <Text style={st.pickerNote}>Turning a slot off reshapes circles (thirds, halves) and recalculates streaks.</Text>
                    </View>
                  ) : null}
                </View>
              ))}

              {/* appearance */}
              <Text style={[st.sectionLabel, { marginTop: 12 }]}>APPEARANCE</Text>
              <View style={st.slotCard}>
                <View style={st.slotRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={st.goalName}>Dark mode</Text>
                  </View>
                  <Switch
                    value={pendingDark}
                    onValueChange={(v: boolean) => setPendingDark(v)}
                    trackColor={{ false: P.chipBorder, true: P.chipActiveBg }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </View>

              {/* your year */}
              <Text style={[st.sectionLabel, { marginTop: 12 }]}>YOUR YEAR</Text>
              <View style={st.slotCard}>
                <View style={st.slotRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={st.goalName}>Start date</Text>
                    <Text style={st.goalKind}>{fmtLong(startDateObj).toUpperCase()}</Text>
                  </View>
                  <DateTimePicker
                    value={startDateObj}
                    mode="date"
                    display={Platform.OS === "ios" ? "compact" : "default"}
                    maximumDate={new Date(now.getFullYear() + 1, 11, 31)}
                    minimumDate={new Date(now.getFullYear() - 2, 0, 1)}
                    onChange={(e: any, d?: Date) => { if (d && e.type !== "dismissed") debouncedStart(d); }}
                    style={{ maxWidth: 120 }}
                  />
                </View>
              </View>

              {restartOpen ? (
                <View style={[st.slotCard, { borderColor: P.dangerBorder }]}>
                  <Text style={st.dangerTitle}>Start over</Text>
                  <Text style={st.restartWarn}>
                    This deletes every check-in, streak and note. Your goals and settings stay. This cannot be undone.
                  </Text>
                  <View style={st.dateRow}>
                    <Text style={st.goalKind}>FROM</Text>
                    <Text style={st.goalName}>{fmtLong(restartDate)}</Text>
                    <DateTimePicker
                      value={restartDate}
                      mode="date"
                      display={Platform.OS === "ios" ? "compact" : "default"}
                      maximumDate={new Date(now.getFullYear() + 1, 11, 31)}
                      minimumDate={new Date(now.getFullYear() - 2, 0, 1)}
                      onChange={(e: any, d?: Date) => { if (d && e.type !== "dismissed") setRestartDate(d); }}
                      style={{ maxWidth: 110 }}
                    />
                  </View>
                  <TextInput
                    value={resetText}
                    onChangeText={(t) => setResetText(t.toUpperCase())}
                    placeholder="Type RESET to confirm"
                    placeholderTextColor={P.sub}
                    style={[st.input, { marginBottom: 0 }]}
                  />
                  <Pressable
                    onPress={() => onDoRestart(restartDate)}
                    disabled={resetText !== "RESET"}
                    style={[st.dangerBtn, resetText !== "RESET" ? { opacity: 0.4 } : null]}
                  >
                    <Text style={st.dangerBtnText}>Erase and start over</Text>
                  </Pressable>
                  <Pressable onPress={() => { setRestartOpen(false); setResetText(""); }}>
                    <Text style={st.offLink}>Cancel</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable style={st.slotCard} onPress={() => { setRestartOpen(true); setRestartDate(new Date()); setResetText(""); }}>
                  <View style={st.slotRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={st.goalName}>Start over</Text>
                      <Text style={st.goalKind}>WIPE PROGRESS, PICK A NEW DAY ONE</Text>
                    </View>
                  </View>
                </Pressable>
              )}

              {/* daily reminder */}
              <Text style={[st.sectionLabel, { marginTop: 12 }]}>DAILY REMINDER</Text>
              <View style={st.slotCard}>
                <View style={st.slotRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={st.goalName}>Daily reminder</Text>
                    <Text style={st.goalKind}>{reminder.on ? timeLabel(reminder.h, reminder.m).toUpperCase() : "OFF"}</Text>
                  </View>
                  {reminder.on ? (
                    <DateTimePicker
                      value={new Date(2000, 0, 1, reminder.h, reminder.m)}
                      mode="time"
                      display={Platform.OS === "ios" ? "compact" : "default"}
                      onChange={(e: any, d?: Date) => { if (d && e.type !== "dismissed") debouncedTime(d); }}
                      style={{ maxWidth: 110 }}
                    />
                  ) : (
                    <Pressable onPress={() => onSetReminder(20, 0)} style={st.smallBtn}>
                      <Text style={st.smallBtnText}>Set time</Text>
                    </Pressable>
                  )}
                  {reminder.on ? (
                    <Pressable onPress={onDisableReminder} style={st.smallBtn} hitSlop={8}>
                      <Text style={st.smallBtnText}>Turn off</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>

              {/* on track definition */}
              <Text style={[st.sectionLabel, { marginTop: 12 }]}>ON TRACK</Text>
              <View style={st.slotCard}>
                <Text style={st.goalKind}>WHAT COUNTS AS AN ON-TRACK DAY</Text>
                <View style={[st.chipWrap, { marginTop: 10 }]}>
                  {ruleOptions.map((o) => (
                    <Pressable
                      key={o.v}
                      onPress={() => onSetRule(o.v)}
                      style={[st.chip, onTrackRule === o.v ? st.chipActive : null]}
                    >
                      <Text style={[st.chipText, onTrackRule === o.v ? st.chipTextActive : null]}>{o.l}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={st.pickerNote}>Shown as a percentage on the home screen.</Text>
              </View>

              {/* privacy */}
              <Text style={[st.sectionLabel, { marginTop: 12 }]}>PRIVACY</Text>
              <View style={st.slotCard}>
                <Text style={st.privacyText}>
                  No accounts. No cloud. No analytics. No ads. Nothing you do here ever leaves this device.
                </Text>
                <Pressable onPress={onEraseAll} style={st.dangerBtn}>
                  <Text style={st.dangerBtnText}>Erase all data</Text>
                </Pressable>
              </View>

              <Text style={st.footerNote}>On Track · the habit tracker that doesn't track you</Text>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// ---------------- app ----------------
export default function App() {
  return (
    <SafeAreaProvider>
      <AppInner />
    </SafeAreaProvider>
  );
}

function AppInner() {
  const insets = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<AppData>(defaultData);
  const [sheet, setSheet] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pillOpen, setPillOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [todayVisible, setTodayVisible] = useState(true);
  const [, setTick] = useState(0);
  const listRef = useRef<any>(null);
  const wasPerfectOnOpen = useRef(false);

  // load
  useEffect(() => {
    (async () => {
      if (DEMO) {
        setData(seedDemo());
        setReady(true);
        return;
      }
      try {
        const raw = await AsyncStorage.getItem(STORE_KEY);
        if (raw) {
          setData({ ...defaultData(), ...JSON.parse(raw) });
          setToast("Your year, loaded from this device.");
        }
      } catch (e) { /* first run */ }
      setReady(true);
    })();
  }, []);

  // save on every change + when going to background
  useEffect(() => {
    if (ready && !DEMO) AsyncStorage.setItem(STORE_KEY, JSON.stringify(data)).catch(() => {});
  }, [data, ready]);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      setTick((t) => t + 1);
      if (s === "background" && !DEMO) AsyncStorage.setItem(STORE_KEY, JSON.stringify(data)).catch(() => {});
    });
    return () => sub.remove();
  }, [data]);

  // local notifications handler
  useEffect(() => {
    try {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true, shouldShowBanner: true, shouldShowList: true,
          shouldPlaySound: true, shouldSetBadge: false,
        } as any),
      });
    } catch (e) { /* app still works without notifications */ }
  }, []);

  // toast auto-dismiss
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  // "now"
  const now = new Date();
  const todayKey = fmtKey(now);
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  // derived
  const { days, notes, labels, enabled, reminder, theme, startDate, onTrackRule } = data;
  const dark = theme === "dark";
  const P = dark ? PAL.dark : PAL.light;
  const active = useMemo(() => [0, 1, 2, 3].filter((i) => enabled[i]), [enabled]);
  const activeKey = active.join("");
  const n = active.length;
  const st = useMemo(() => makeStyles(dark ? PAL.dark : PAL.light), [dark]);
  const startDateObj = useMemo(() => dateFromKey(startDate), [startDate]);

  const gridDates = useMemo(() => {
    const out: Date[] = [];
    const s = startDateObj;
    for (let i = 0; i < GRID_DAYS; i++) out.push(new Date(s.getFullYear(), s.getMonth(), s.getDate() + i));
    return out;
  }, [startDateObj]);
  const gridEndKey = useMemo(() => fmtKey(gridDates[gridDates.length - 1]), [gridDates]);
  const todayInGrid = todayKey >= startDate && todayKey <= gridEndKey;

  const retroDate = new Date(now);
  retroDate.setDate(retroDate.getDate() - 1);
  const retroKey = fmtKey(retroDate);
  const retroOpen = now.getHours() < 12 && retroKey >= startDate && retroKey <= gridEndKey;

  const isPerfect = (k: string) => {
    const c = days[k];
    return !!c && active.every((s) => c[s]);
  };
  const metCount = (c?: Checks) => (c ? active.reduce((a, s) => a + (c[s] ? 1 : 0), 0) : 0);
  const ruleThreshold = onTrackRule === "any" || onTrackRule === "perfect" ? null : Math.min(Number(onTrackRule), n);
  const dayQualifies = (k: string) => {
    const c = days[k];
    if (!c) return false;
    if (onTrackRule === "any") return true;
    if (ruleThreshold === null) return active.every((s) => c[s]);
    return metCount(c) >= ruleThreshold;
  };

  // rows for the grid
  const rows = useMemo(() => {
    type Row = { type: "month"; m: number; y: number } | { type: "cells"; cells: Date[] };
    const out: Row[] = [];
    let currentKey = "";
    let bucket: Date[] = [];
    const flush = () => {
      for (let i = 0; i < bucket.length; i += 10) out.push({ type: "cells", cells: bucket.slice(i, i + 10) });
      bucket = [];
    };
    gridDates.forEach((d) => {
      const mk = `${d.getFullYear()}-${d.getMonth()}`;
      if (mk !== currentKey) {
        flush();
        out.push({ type: "month", m: d.getMonth(), y: d.getFullYear() });
        currentKey = mk;
      }
      bucket.push(d);
    });
    flush();
    return out;
  }, [gridDates]);

  const layout = useMemo(() => {
    let off = 0;
    const offs: number[] = [];
    const lens: number[] = [];
    rows.forEach((r) => {
      offs.push(off);
      const h = r.type === "month" ? DIV_H : ROW_H;
      lens.push(h);
      off += h;
    });
    return { offs, lens };
  }, [rows]);

  const todayRowIndex = useMemo(() => {
    if (!todayInGrid) return 0;
    for (let i = 0; i < rows.length; i++) {
      const r: any = rows[i];
      if (r.type === "cells" && r.cells.some((d: Date) => fmtKey(d) === todayKey)) return i;
    }
    return rows.length - 1;
  }, [rows, todayKey, todayInGrid]);

  // stats: current streak, best streak, perfect days, on-track %
  const stats = useMemo(() => {
    let cur = 0, prevCur = 0, best = 0, perfect = 0, onTrackDays = 0, elapsed = 0;
    for (const d of gridDates) {
      const k = fmtKey(d);
      if (k > todayKey) break;
      elapsed++;
      const c = days[k];
      if (c) {
        const met = metCount(c);
        if (onTrackRule === "any") onTrackDays++;
        else if (ruleThreshold === null ? active.every((s) => c[s]) : met >= (ruleThreshold as number)) onTrackDays++;
        const perf = active.every((s) => c[s]);
        if (perf) {
          perfect++;
          cur++;
          if (cur > best) best = cur;
        } else cur = 0;
        if (k === todayKey) prevCur = cur;
      } else {
        cur = 0;
        if (k === todayKey) prevCur = cur;
      }
    }
    const todayPerfect = todayInGrid && isPerfect(todayKey);
    const current = todayPerfect ? cur : prevCur;
    const onTrackPct = elapsed ? Math.round((onTrackDays / elapsed) * 100) : 0;
    return { current, best, perfect, onTrackPct };
  }, [days, enabled, startDate, todayKey, onTrackRule]);

  const daysToStart = useMemo(() => {
    if (todayKey >= startDate) return 0;
    return Math.max(1, Math.round((startDateObj.getTime() - todayMidnight.getTime()) / 86400000));
  }, [startDate, startDateObj, todayKey, todayMidnight]);

  // viewability: "Jump to today" only while today is off screen
  const todayRowIndexRef = useRef(todayRowIndex);
  todayRowIndexRef.current = todayRowIndex;
  const onViewableItemsChanged = useRef(({ viewableItems }: any) => {
    const vis = viewableItems.some((v: any) => v.index === todayRowIndexRef.current);
    setTodayVisible((prev) => (prev === vis ? prev : vis));
  }).current;
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 50 }).current;

  // scroll to today once loaded (or to the top if the year hasn't started)
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      try {
        listRef.current?.scrollToIndex({ index: todayRowIndex, viewPosition: 0.45, animated: false });
      } catch (e) { /* fine */ }
    }, 120);
    return () => clearTimeout(t);
  }, [ready, todayRowIndex]);

  // helpers
  const showToast = (msg: string) => setToast(msg);
  const segWord = (count: number) =>
    count === 4 ? "quarters" : count === 3 ? "thirds" : count === 2 ? "halves" : "full circles";

  const toggleSlot = (s: number) => {
    if (enabled[s] && active.length <= 1) {
      showToast("Keep at least one goal on.");
      return;
    }
    const turningOn = !enabled[s];
    const after = active.length + (turningOn ? 1 : -1);
    setData((prev) => {
      const e = [...prev.enabled];
      e[s] = !e[s];
      return { ...prev, enabled: e };
    });
    showToast(turningOn
      ? `${labels[s]} back on. Circles are ${segWord(after)}.`
      : `${labels[s]} off. Circles are ${segWord(after)}.`);
  };

  const selectAllGoals = () => {
    setData((prev) => ({ ...prev, enabled: [true, true, true, true] }));
    showToast("All four back on.");
  };

  const openDay = (k: string, dt: Date) => {
    if (k === todayKey || (retroOpen && k === retroKey)) {
      wasPerfectOnOpen.current = isPerfect(k);
      setSheet(k);
      return;
    }
    if (k > todayKey) {
      showToast("Not yet. This one's yours to win.");
      return;
    }
    // sealed past day: open read-only — look back, never edit
    wasPerfectOnOpen.current = true; // never auto-close a sealed day
    setSheet(k);
  };

  const toggle = (k: string, slot: number) => {
    setData((prev) => {
      const c = [...(prev.days[k] || [false, false, false, false])];
      c[slot] = !c[slot];
      return { ...prev, days: { ...prev.days, [k]: c } };
    });
  };

  // Done records the day, even with zero goals ticked (counts under the "Any check-in" rule)
  const dayDone = (k: string) => {
    if (!days[k]) {
      setData((prev) => ({ ...prev, days: { ...prev.days, [k]: [false, false, false, false] } }));
    }
    setSheet(null);
  };

  const setNote = (k: string, t: string) => {
    setData((prev) => {
      const nextNotes = { ...prev.notes };
      if (t.trim()) nextNotes[k] = t.slice(0, NOTE_LIMIT);
      else delete nextNotes[k];
      return { ...prev, notes: nextNotes };
    });
  };

  const setSlot = (slot: number, label: string | null) => {
    setData((prev) => {
      const nextLabels = [...prev.labels];
      nextLabels[slot] = label ?? DEFAULT_LABELS[slot];
      const nextEnabled = [...prev.enabled];
      nextEnabled[slot] = label !== null;
      return { ...prev, labels: nextLabels, enabled: nextEnabled };
    });
  };

  const setOnTrackRule = (rule: string) => {
    setData((prev) => ({ ...prev, onTrackRule: rule as AppData["onTrackRule"] }));
    showToast("On-track definition saved.");
  };

  // auto-close shortly after the day becomes perfect
  useEffect(() => {
    if (!sheet || wasPerfectOnOpen.current) return;
    if (isPerfect(sheet)) {
      const t = setTimeout(() => {
        setSheet(null);
        showToast("Perfect day. Streak extended.");
      }, 700);
      return () => clearTimeout(t);
    }
  }, [sheet, days, enabled]);

  // reminder
  const enableReminder = async (h: number, m: number) => {
    try {
      const perm = await Notifications.requestPermissionsAsync();
      const granted = perm.granted || (perm as any).status === "granted";
      if (!granted) showToast("Notifications are off. Enable them in system settings.");
      await Notifications.cancelAllScheduledNotificationsAsync();
      await Notifications.scheduleNotificationAsync({
        content: { title: "On Track", body: "Ten seconds: tap today's circle, check your goals, close the app." },
        trigger: { type: "daily", hour: h, minute: m, repeats: true } as any,
      });
      setData((prev) => ({ ...prev, reminder: { on: true, h, m } }));
      showToast(`Reminder set for ${timeLabel(h, m)}. One nudge a day.`);
    } catch (e) {
      showToast("Could not schedule the reminder.");
    }
  };
  const disableReminder = async () => {
    try { await Notifications.cancelAllScheduledNotificationsAsync(); } catch (e) { /* noop */ }
    setData((prev) => ({ ...prev, reminder: { ...prev.reminder, on: false } }));
  };

  // dates and destructive actions
  const setStartDate = (d: Date) => {
    setData((prev) => ({ ...prev, startDate: fmtKey(d) }));
    showToast(`Grid now starts ${fmtLong(d)}.`);
  };

  const doRestart = (d: Date) => {
    setData((prev) => ({
      ...defaultData(),
      theme: prev.theme,
      labels: prev.labels,
      enabled: prev.enabled,
      reminder: prev.reminder,
      onTrackRule: prev.onTrackRule,
      startDate: fmtKey(d),
    }));
    setSettingsOpen(false);
    showToast(`Fresh start. Day one: ${fmtLong(d)}.`);
  };

  const eraseAll = () => {
    Alert.alert(
      "Erase everything?",
      "All check-ins, streaks, notes and settings on this device will be deleted. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Erase",
          style: "destructive",
          onPress: async () => {
            try { await AsyncStorage.removeItem(STORE_KEY); } catch (e) { /* noop */ }
            setData((prev) => ({ ...defaultData(), theme: prev.theme }));
            setSettingsOpen(false);
            showToast("Everything erased. Fresh start.");
          },
        },
      ]
    );
  };

  // render helpers
  const monthSummary = (m: number, y: number) => {
    let elapsed = 0;
    let perfect = 0;
    for (const d of gridDates) {
      if (d.getMonth() === m && d.getFullYear() === y) {
        const k = fmtKey(d);
        if (k <= todayKey) {
          elapsed++;
          if (isPerfect(k)) perfect++;
        }
      }
    }
    return { elapsed, perfect };
  };

  const renderItem = ({ item }: any) => {
    if (item.type === "month") {
      const ms = monthSummary(item.m, item.y);
      return (
        <View style={st.monthRow}>
          <Text style={st.monthName}>{MONTHS[item.m].toUpperCase()}</Text>
          {ms.elapsed > 0 ? (
            <Text style={st.monthStats}>{`${item.y} · ${ms.perfect}/${ms.elapsed} perfect`}</Text>
          ) : (
            <Text style={st.monthStats}>{String(item.y)}</Text>
          )}
        </View>
      );
    }
    const fill = 10 - item.cells.length;
    return (
      <View style={st.gridRow}>
        {item.cells.map((dt: Date) => {
          const k = fmtKey(dt);
          const c = days[k];
          const note = notes[k];
          return (
            <GridCell
              key={k}
              k={k}
              dayNum={dt.getDate()}
              future={k > todayKey}
              isToday={k === todayKey}
              isRetro={retroOpen && k === retroKey}
              hasNote={!!note && note.trim() !== ""}
              checksKey={c ? c.map((b) => (b ? "1" : "0")).join("") : ""}
              activeKey={activeKey}
              dark={dark}
              onOpen={openDay}
            />
          );
        })}
        {Array.from({ length: fill }).map((_, i) => (
          <View key={"pad" + i} style={{ width: CELL, height: CELL }} />
        ))}
      </View>
    );
  };

  if (!ready) {
    return (
      <View style={[st.safe, { alignItems: "center", justifyContent: "center" }]}>
        <Text style={{ color: P.sub }}>Loading your year…</Text>
      </View>
    );
  }

  return (
    <SafeAreaView style={st.safe}>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <View style={{ flex: 1 }}>
        {/* header */}
        <View style={st.header}>
          <View style={st.headerTop}>
            <View style={{ flex: 1 }}>
              <Text style={st.title}>On Track</Text>
              <Text style={st.subtitle}>{`${GRID_DAYS} days · everything stays on this device`}</Text>
            </View>
            <Pressable onPress={() => setPillOpen(!pillOpen)} style={st.streakPill} hitSlop={6}>
              <Text style={st.streakText}>{`🔥 ${stats.current}`}</Text>
            </Pressable>
            <Pressable onPress={() => setSettingsOpen(true)} style={st.gearBtn} hitSlop={10}>
              <Svg width={22} height={22} viewBox="0 0 24 24">
                <Circle cx={12} cy={12} r={5.2} fill="none" stroke={P.gearText} strokeWidth={2.4} />
                {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                  <Rect key={deg} x={10.8} y={2.8} width={2.4} height={4.2} rx={1.2} fill={P.gearText} transform={`rotate(${deg} 12 12)`} />
                ))}
              </Svg>
            </Pressable>
          </View>

          {pillOpen ? (
            <View style={st.pillCard}>
              <Text style={st.pillCardTitle}>🔥 CURRENT STREAK</Text>
              <Text style={st.pillCardText}>
                {n === 4 ? "Perfect days in a row — all four goals met." : `Days in a row where all ${n} selected goals were met.`}
              </Text>
            </View>
          ) : null}

          <View style={st.statsRow}>
            <View style={st.statCard}>
              <Text style={st.statValue}>{String(stats.best)}</Text>
              <Text style={st.statLabel}>BEST STREAK</Text>
            </View>
            <View style={st.statCard}>
              <Text style={st.statValue}>{String(stats.perfect)}</Text>
              <Text style={st.statLabel}>PERFECT DAYS</Text>
            </View>
            <View style={st.statCard}>
              <Text style={st.statValue}>{`${stats.onTrackPct}%`}</Text>
              <Text style={st.statLabel}>ON TRACK</Text>
            </View>
          </View>

          {/* legend: tap a chip to toggle a goal on or off */}
          <View style={st.legend}>
            {[0, 1, 2, 3].map((s) => {
              const on = enabled[s];
              const idx = active.indexOf(s);
              return (
                <Pressable
                  key={s}
                  onPress={() => toggleSlot(s)}
                  style={[st.legendChip, !on && st.legendChipOff, { borderColor: on ? SLOT_COLORS[s] + "66" : P.chipBorder }]}
                >
                  <SlotIcon slot={s} wedgeIndex={on ? idx : -1} n={n} size={14} dark={dark} />
                  <Text style={[st.legendText, !on && st.legendTextOff]}>{labels[s]}</Text>
                </Pressable>
              );
            })}
            {enabled.some((x) => !x) ? (
              <Pressable onPress={selectAllGoals} style={st.selectAllChip}>
                <Text style={st.selectAllText}>Select all</Text>
              </Pressable>
            ) : null}
          </View>

          {daysToStart > 0 ? (
            <View style={st.banner}>
              <Text style={st.bannerTitle}>{`Your year starts ${fmtLong(startDateObj)}`}</Text>
              <Text style={st.bannerText}>{daysToStart} {daysToStart === 1 ? "day" : "days"} to go. Set up your four goals meanwhile.</Text>
            </View>
          ) : todayInGrid && !isPerfect(todayKey) ? (
            <Text style={st.hint}>Tap today's circle to check in.</Text>
          ) : null}
        </View>

        {/* grid */}
        <View style={{ flex: 1 }}>
          <FlatListWrapper
            listRef={listRef}
            rows={rows}
            renderItem={renderItem}
            layout={layout}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={viewabilityConfig}
          />
        </View>

        {/* jump to today, only while today is off screen */}
        {todayInGrid && !todayVisible ? (
          <Pressable
            style={({ pressed }) => [st.fab, { opacity: pressed ? 0.8 : 1, bottom: 20 + insets.bottom }]}
            onPress={() => {
              try { listRef.current?.scrollToIndex({ index: todayRowIndex, viewPosition: 0.45, animated: true }); } catch (e) { /* noop */ }
            }}
          >
            <Text style={st.fabText}>Jump to today</Text>
          </Pressable>
        ) : null}

        {toast ? (
          <View style={[st.toast, { bottom: 84 + insets.bottom }]} pointerEvents="none">
            <Text style={st.toastText}>{toast}</Text>
          </View>
        ) : null}

        {/* check-in sheet */}
        {sheet ? (
          <CheckSheet
            key={sheet}
            sheetKey={sheet}
            days={days}
            notes={notes}
            labels={labels}
            active={active}
            dark={dark}
            st={st}
            P={P}
            insets={insets}
            retroOpen={retroOpen}
            retroKey={retroKey}
            readOnly={sheet !== todayKey && !(retroOpen && sheet === retroKey)}
            isPerfect={isPerfect}
            onToggle={toggle}
            onSetNote={setNote}
            onClose={() => setSheet(null)}
            onDone={dayDone}
          />
        ) : null}

        {/* settings sheet */}
        {settingsOpen ? (
          <SettingsSheet
            labels={labels}
            enabled={enabled}
            active={active}
            reminder={reminder}
            onTrackRule={onTrackRule}
            theme={theme}
            startDate={startDate}
            dark={dark}
            st={st}
            P={P}
            insets={insets}
            onSetSlot={setSlot}
            onSetStartDate={setStartDate}
            onDoRestart={doRestart}
            onSetReminder={enableReminder}
            onDisableReminder={disableReminder}
            onEraseAll={eraseAll}
            onApplyTheme={(v: boolean) => {
              showToast("Switching colours…");
              setData((prev) => ({ ...prev, theme: v ? "dark" : "light" }));
            }}
            onSetRule={setOnTrackRule}
            onClose={() => setSettingsOpen(false)}
          />
        ) : null}
      </View>
    </SafeAreaView>
  );
}