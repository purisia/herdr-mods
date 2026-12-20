// Agent session resume dialog (top-right "세션 복구" button, or the palette).
//  - 복구 대기: sessions from before the last reboot that aren't running yet → 복구 / 제외
//  - 지금 저장 중: sessions open in Herdr now (saved every 5 minutes by tabs-resume)
// The saving and restoring logic is in ./store.js.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, shared, closeOverlay, notify, theme, checking, exec } from "herdr";
import { SHARED_KEY, loadSnapshot, snapshotNow, dismissPending, statusOf, resumeOne } from "./store.js";

const shortId = (id) => (id ? String(id).slice(0, 8) : "");
const when = (iso) => (iso ? new Date(iso).toLocaleString() : "");

export default class AgentResume extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.snap = shared(SHARED_KEY) ?? null;
    this.status = {}; // session -> running | stopped | gone | checking | resumed
    this.busy = false;
    this.message = "";
    if (checking()) return;
    cx.spawn(async (cx) => {
      if (!this.snap) this.snap = await loadSnapshot();
      cx.notify();
      await this.refreshStatus(cx);
    });
    cx.timer.every(5000, (cx) => cx.spawn(async (cx) => this.refreshStatus(cx)));
  }

  snapshot() { return shared(SHARED_KEY) ?? this.snap; }

  async refreshStatus(cx) {
    const pending = this.snapshot()?.pending ?? [];
    for (const e of pending) {
      if (this.status[e.session] === "resumed") continue;
      this.status[e.session] = await statusOf(e);
    }
    cx.notify();
  }

  resume(cx, list) {
    if (this.busy || !list.length) return;
    this.busy = true;
    this.message = "복구 중…";
    cx.notify();
    cx.spawn(async (cx) => {
      let ok = 0, fail = 0;
      const done = [];
      for (const e of list) {
        this.status[e.session] = "checking";
        cx.notify();
        try {
          const r = await resumeOne(e, run);
          this.status[e.session] = r === "running" || r === "busy" ? "running" : "resumed";
          if (r !== "running" && r !== "busy") ok++;
          done.push(e.session);
        } catch (err) {
          this.status[e.session] = "failed";
          fail++;
          console.log(`agent-resume ${e.terminal}: ${err}`);
        }
        cx.notify();
      }
      this.message = `복구 ${ok}개` + (fail ? ` · 실패 ${fail}개` : "");
      if (ok) notify({ title: "에이전트 세션 복구", body: this.message, level: fail ? "warning" : "success" });
      // Take resumed (or already running) sessions off the restore list right away.
      if (done.length) {
        try { this.snap = await dismissPending(done); } catch (err) { console.log(`agent-resume dismiss: ${err}`); }
      }
      cx.notify();
      // Give the agents a moment to start, then save so restored ones leave the list.
      await exec("powershell", ["-NoProfile", "-Command", "Start-Sleep -Seconds 10"], { timeout: 20000 });
      try { this.snap = await snapshotNow(this.snapshot()?.boot ?? null); } catch (err) { console.log(`agent-resume save: ${err}`); }
      this.busy = false;
      cx.notify();
    });
  }

  dismiss(cx, list) {
    cx.spawn(async (cx) => {
      try { this.snap = await dismissPending(list.map((e) => e.session)); } catch (err) { console.log(`agent-resume dismiss: ${err}`); }
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    const snap = this.snapshot();
    const pending = snap?.pending ?? [];
    const entries = snap?.entries ?? [];
    const todo = pending.filter((e) => !["running", "resumed", "checking", "busy"].includes(this.status[e.session]));
    const label = { running: "실행 중", stopped: "꺼짐", gone: "터미널 없음", checking: "확인 중…", resumed: "복구함", failed: "실패", busy: "시작 중" };
    const color = { running: t.done, resumed: t.done, stopped: t.blocked, gone: t.muted, checking: t.dim, failed: t.blocked, busy: t.working };

    const button = (id, text, primary, onClick, disabled) =>
      h_flex().id(id).h(28).px(11).items_center().rounded(7).border_1().flex_none()
        .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
        .text_color(primary ? t.solid_foreground : t.foreground)
        .when(disabled, (el) => el.opacity(0.5))
        .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(onClick))
        .child(text);

    const info = (e) =>
      v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_color(t.foreground).child(e.title || `${e.agent} 세션`))
        .child(div().truncate().text_size(11).text_color(t.dim)
          .child(`${e.where ?? e.terminal} · ${e.agent} · ${shortId(e.session)} · ${e.cwd ?? ""}`));

    const pendingRow = (e, i) => {
      const st = this.status[e.session] ?? "checking";
      const can = st === "stopped" || st === "gone" || st === "failed";
      return h_flex().id(`p-${i}`).gap(10).px(10).py(8).rounded(6).items_center().bg(t.surface)
        .child(div().w(8).h(8).rounded(4).flex_none().bg(color[st] ?? t.dim))
        .child(info(e))
        .child(div().text_size(11).flex_none().text_color(color[st] ?? t.dim).child(label[st] ?? st))
        .when(can, (el) => el
          .child(button(`r-${i}`, "복구", false, (_ev, cx) => this.resume(cx, [e]), this.busy))
          .child(button(`x-${i}`, "제외", false, (_ev, cx) => this.dismiss(cx, [e]), this.busy)));
    };

    const entryRow = (e, i) =>
      h_flex().id(`e-${i}`).gap(10).px(10).py(6).rounded(6).items_center()
        .child(div().w(8).h(8).rounded(4).flex_none().bg(t.done))
        .child(info(e));

    const heading = (text) => div().text_size(12).font_semibold().text_color(t.muted).pt(4).child(text);

    return v_flex()
      .id("agent-resume")
      .track_focus(this.handle)
      .on_key_down((ev, cx) => {
        if (ev.key === "escape") closeOverlay(props().overlay);
        else if (ev.key === "enter") this.resume(cx, todo);
        else return;
        cx.stop_propagation();
      })
      .size_full().min_h(0).p(18).gap(10).rounded(8).bg(t.popover).text_size(13)
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().text_color(t.foreground).child("에이전트 세션 복구"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().text_size(11).text_color(t.muted).child(
        snap ? `마지막 저장 ${when(snap.saved)} · Herdr에 열린 세션을 5분마다 저장` : "아직 저장된 세션이 없습니다."))
      .child(v_flex().flex_1().min_h(0).gap(6).overflow_y_scrollbar()
        .child(heading(`재부팅 전 세션 (복구 대기 ${pending.length}개)`))
        .children(pending.length ? pending.map(pendingRow)
          : [div().px(10).text_size(12).text_color(t.dim).child("복구할 세션이 없습니다.")])
        .child(heading(`지금 저장 중인 세션 (${entries.length}개)`))
        .children(entries.length ? entries.map(entryRow)
          : [div().px(10).text_size(12).text_color(t.dim).child("Herdr에서 실행 중인 에이전트 세션이 없습니다.")]))
      .child(h_flex().items_center().gap(8).text_size(12)
        .child(div().flex_1().truncate().text_color(t.muted).child(this.message))
        .when(todo.length > 0, (el) => el.child(button("dismiss-all", "모두 제외", false, (_ev, cx) => this.dismiss(cx, todo), this.busy)))
        .child(button("close", "닫기", false, () => closeOverlay(props().overlay), false))
        .child(button("all", todo.length ? `모두 복구 (${todo.length})` : "복구할 것 없음", true,
          (_ev, cx) => this.resume(cx, todo), this.busy || !todo.length)));
  }
}
