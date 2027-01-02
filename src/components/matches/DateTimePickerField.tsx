import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { colors, radius, spacing } from '../../theme/tokens';

/**
 * Pure-RN date/time picker (no native module needed).
 * - `mode="date"` → month calendar
 * - `mode="time"` → hour/minute wheels
 * - `mode="datetime"` → calendar + time in one sheet
 * Value format: date `YYYY-MM-DD`, time `HH:MM`, datetime `YYYY-MM-DDTHH:MM`.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function pad(n: number): string { return String(n).padStart(2, '0'); }
function daysInMonth(y: number, m: number): number { return new Date(y, m + 1, 0).getDate(); }

function parseValue(value: string, mode: 'date' | 'time' | 'datetime'): { date: Date; hour: number; minute: number } {
  const now = new Date();
  let y = now.getFullYear(); let mo = now.getMonth(); let d = now.getDate(); let h = 0; let mi = 0;
  if (mode === 'date' || mode === 'datetime') {
    const dm = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? '');
    if (dm) { y = Number(dm[1]); mo = Number(dm[2]) - 1; d = Number(dm[3]); }
  }
  if (mode === 'time' || mode === 'datetime') {
    const tm = /T?(\d{2}):(\d{2})/.exec(value ?? '');
    if (tm) { h = Number(tm[1]); mi = Number(tm[2]); }
  }
  return { date: new Date(y, mo, d), hour: h, minute: mi };
}

export function DateTimePickerField({
  label,
  mode,
  value,
  placeholder,
  description,
  onChange,
  preventPast = true,
}: {
  label: string;
  mode: 'date' | 'time' | 'datetime';
  value: string;
  placeholder?: string;
  description?: string;
  onChange: (value: string) => void;
  preventPast?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const parsed = parseValue(value, mode);
  const [year, setYear] = useState(parsed.date.getFullYear());
  const [month, setMonth] = useState(parsed.date.getMonth());
  const [day, setDay] = useState(parsed.date.getDate());
  const [hour, setHour] = useState(parsed.hour);
  const [minute, setMinute] = useState(parsed.minute);

  const grid = useMemo(() => {
    const firstWeekday = new Date(year, month, 1).getDay();
    const total = daysInMonth(year, month);
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
    for (let d = 1; d <= total; d += 1) cells.push(d);
    return cells;
  }, [year, month]);

  const today = new Date();
  const isPast = (d: number) => preventPast && new Date(year, month, d, 23, 59, 59).getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const selectionIsPast = preventPast && mode === 'datetime' &&
    new Date(year, month, day, hour, minute).getTime() < today.getTime();

  const confirm = () => {
    if (selectionIsPast || (mode !== 'time' && isPast(day))) return;
    if (mode === 'date') onChange(`${year}-${pad(month + 1)}-${pad(day)}`);
    else if (mode === 'time') onChange(`${pad(hour)}:${pad(minute)}`);
    else onChange(`${year}-${pad(month + 1)}-${pad(day)}T${pad(hour)}:${pad(minute)}`);
    setOpen(false);
  };

  const display = value ? formatDisplay(value, mode) : placeholder || (mode === 'time' ? 'Select time' : mode === 'date' ? 'Select date' : 'Select date & time');
  const openPicker = () => {
    const current = parseValue(value, mode);
    setYear(current.date.getFullYear());
    setMonth(current.date.getMonth());
    setDay(current.date.getDate());
    setHour(current.hour);
    setMinute(current.minute);
    setOpen(true);
  };

  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.label}>{label}</Text>
      {description ? <Text style={styles.description}>{description}</Text> : null}
      <Pressable style={styles.input} onPress={openPicker}>
        <Ionicons name={mode === 'time' ? 'time-outline' : 'calendar-outline'} size={16} color={colors.textMuted} />
        <Text style={[styles.inputText, !value && { color: colors.textFaint }]}>{display}</Text>
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>{label}</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={10}><Ionicons name="close" size={22} color={colors.textMuted} /></Pressable>
            </View>

            {(mode === 'date' || mode === 'datetime') ? (
              <ScrollView>
                <View style={styles.monthNav}>
                  <Pressable onPress={() => { const date = new Date(year, month - 1, 1); setYear(date.getFullYear()); setMonth(date.getMonth()); setDay(Math.min(day, daysInMonth(date.getFullYear(), date.getMonth()))); }} style={styles.navBtn}><Ionicons name="chevron-back" size={18} color={colors.white} /></Pressable>
                  <Text style={styles.monthLabel}>{MONTHS[month]} {year}</Text>
                  <Pressable onPress={() => { const date = new Date(year, month + 1, 1); setYear(date.getFullYear()); setMonth(date.getMonth()); setDay(Math.min(day, daysInMonth(date.getFullYear(), date.getMonth()))); }} style={styles.navBtn}><Ionicons name="chevron-forward" size={18} color={colors.white} /></Pressable>
                </View>
                <View style={styles.weekRow}>{DAYS.map((d, i) => <Text key={i} style={styles.weekDay}>{d}</Text>)}</View>
                <View style={styles.calGrid}>
                  {grid.map((d, i) => (
                    <View key={i} style={styles.calCell}>
                      {d !== null ? (
                        <Pressable
                          disabled={isPast(d)}
                          onPress={() => setDay(d)}
                          style={[styles.calDay, day === d && styles.calDayActive, isPast(d) && { opacity: 0.25 }]}
                        >
                          <Text style={[styles.calDayText, day === d && styles.calDayTextActive]}>{d}</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ))}
                </View>
              </ScrollView>
            ) : null}

            {(mode === 'time' || mode === 'datetime') ? (
              <View style={styles.timeRow}>
                <Wheel label="Hour" values={Array.from({ length: 24 }, (_, i) => i)} value={hour} onChange={setHour} />
                <Text style={styles.colon}>:</Text>
                <Wheel label="Minute" values={Array.from({ length: 60 }, (_, i) => i)} value={minute} onChange={setMinute} />
              </View>
            ) : null}

            {selectionIsPast ? <Text style={styles.pastError}>Choose a future time (NPT).</Text> : null}
            <Pressable style={[styles.confirmBtn, (selectionIsPast || (mode !== 'time' && isPast(day))) && { opacity: 0.45 }]} disabled={selectionIsPast || (mode !== 'time' && isPast(day))} onPress={confirm}>
              <Text style={styles.confirmText}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function formatDisplay(value: string, mode: 'date' | 'time' | 'datetime'): string {
  if (mode === 'time') return `${value} NPT`;
  const dateValue = value.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  if (!match) return value;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const dateText = date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  return mode === 'datetime' ? `${dateText} · ${value.slice(11, 16)} NPT` : dateText;
}

function Wheel({ label, values, value, onChange }: { label: string; values: number[]; value: number; onChange: (n: number) => void }) {
  return (
    <View style={{ flex: 1, alignItems: 'center' }}>
      <Text style={styles.wheelLabel}>{label}</Text>
      <ScrollView style={{ maxHeight: 170 }} showsVerticalScrollIndicator={false}>
        {values.map((v) => (
          <Pressable key={v} onPress={() => onChange(v)} style={[styles.wheelItem, value === v && styles.wheelItemActive]}>
            <Text style={[styles.wheelText, value === v && styles.wheelTextActive]}>{pad(v)}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: colors.text, fontWeight: '700', fontSize: 13, marginBottom: 6 },
  description: { color: colors.textMuted, fontSize: 11.5, marginBottom: 6 },
  input: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: 11, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  inputText: { color: colors.text, fontSize: 13.5, flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#0D1422', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: spacing.lg, paddingBottom: 28 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  sheetTitle: { color: colors.white, fontWeight: '800', fontSize: 15 },
  monthNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
  navBtn: { padding: 6, borderRadius: radius.md, backgroundColor: 'rgba(255,255,255,0.08)' },
  monthLabel: { color: colors.white, fontWeight: '800', fontSize: 15 },
  weekRow: { flexDirection: 'row' },
  weekDay: { flex: 1, textAlign: 'center', color: colors.textMuted, fontWeight: '700', fontSize: 11 },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCell: { width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 3 },
  calDay: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  calDayActive: { backgroundColor: colors.primaryBright },
  calDayText: { color: colors.text, fontSize: 13 },
  calDayTextActive: { color: colors.white, fontWeight: '800' },
  timeRow: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.sm },
  colon: { color: colors.white, fontWeight: '800', fontSize: 18 },
  wheelLabel: { color: colors.textMuted, fontSize: 11, marginBottom: 6 },
  wheelItem: { paddingVertical: 7, paddingHorizontal: 18, borderRadius: radius.md },
  wheelItemActive: { backgroundColor: colors.primaryBright },
  wheelText: { color: colors.text, fontSize: 14, textAlign: 'center' },
  wheelTextActive: { color: colors.white, fontWeight: '800' },
  confirmBtn: { backgroundColor: colors.primaryBright, borderRadius: radius.pill, paddingVertical: 12, alignItems: 'center', marginTop: spacing.md },
  confirmText: { color: colors.white, fontWeight: '800', fontSize: 14 },
  pastError: { color: colors.danger, fontSize: 12, textAlign: 'center', marginTop: spacing.sm },
});