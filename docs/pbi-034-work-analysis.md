# PBI-034 — Phân tích công việc

**Thẻ**: `[PBI-034] Xử lý lỗi Critical/High`
**SP / Priority**: ~5 / High · **Phụ thuộc**: sau PBI-033 (k6)
**Phụ trách**: cả nhóm (BE: Tâm, Thắng / FE: Uyên, Thuật)
**BDD**: `docs/features/critical_bug_fixes.feature` (5 scenario)
**Kịch bản kiểm thử**: `docs/pbi-034-test-scenario.md` — 49 case (A–F) + 6 task card giao AI
**Mốc**: Code Freeze **16:00 Thứ Sáu 27/11** — sau đó chỉ hotfix

---

## 1. User story & tiêu chí chấp nhận (đã diễn giải lại)

> Là nhóm phát triển, tôi muốn **không còn lỗi Nghiêm trọng (Critical) hoặc Cao (High) nào được phát hiện** trước phát hành, để người dùng không gặp sự cố nghiêm trọng.

| # | Tiêu chí (nguyên văn đã hiểu) | Diễn giải thao tác được |
|---|---|---|
| AC1 | **Thu thập**: gom lỗi từ QA chéo (Thứ Năm), kết quả k6, rà soát bảo mật. Mỗi lỗi 1 Issue, gắn nhãn Critical/High/Medium, có bước tái hiện, có người phụ trách | Tạo đủ Issue, không gộp nhiều lỗi vào 1 Issue |
| AC2 | **Sửa lỗi**: mỗi lỗi Critical/High được sửa **kèm test trong PR** để tái hiện được. **Không sửa test cho pass giả** (ví dụ test Due Date fail khi chạy chung) | Fix + test đỏ→xanh; nếu không tái hiện được thì ghi bằng chứng thủ công |
| AC3 | **Tối ưu**: xử lý các điểm từ k6 (index DB, cấu hình connection pool), chạy lại k6 để xác nhận | Phần này **thuộc BE (Tâm)**, FE chỉ verify cảm nhận |
| AC4 | **Hồi quy**: chạy lại toàn bộ test + kiểm tra thủ công luồng chính trên **Staging** sau khi sửa | Có log test + checklist thủ công |
| AC5 | **Tồn đọng**: lỗi Medium trở xuống ghi vào danh sách known-issues, **không chặn phát hành** | Danh sách tồn đọng có mức + lý do hoãn |

**Kết quả mong đợi (Definition of Done của thẻ)**
- Không còn Issue Critical/High ở trạng thái mở
- Toàn bộ test xanh trên CI
- k6 chạy lại đạt ngưỡng

---

## 2. Map BDD ↔ việc cần làm ↔ owner

| Scenario (BDD) | Nội dung | Owner | Việc cụ thể | Bằng chứng |
|---|---|---|---|---|
| 1 | Tối ưu BE bằng index + connection pool, cải thiện ≥ 20% | **Tâm** (BE) | Đọc k6, thêm index, chỉnh pool, chạy lại k6 | Báo cáo k6 trước/sau |
| 2 | Xử lý 100% lỗi Critical/High | **Cả nhóm** | Chốt danh sách lỗi → fix → verify | Danh sách Issue đóng + PR |
| 3 | Ổn định đa trình duyệt (Chrome, Firefox, Edge, Safari) | **Thuật** | Ma trận 4 engine × luồng chính trên Staging | Ảnh chụp + ma trận Pass/Fail |
| 4 | Responsive 360px và 1440px | **Uyên** (chính) + **Thuật** (bổ sung) | Uyên: 360/1440 toàn màn hình. Thuật: 320/375/768 ở component rủi ro | Ảnh chụp có kích thước |
| 5 | Light/Dark mode | **Uyên** | Chuyển theme, kiểm contrast | Ảnh chụp 2 theme |

> **Ranh giới quan trọng**: AC3 (index/pool/k6) **không phải việc FE**. Phần của Thuật trong thẻ này là **Scenario 2 (lỗi FE) + Scenario 3 (đa trình duyệt) + phần bổ sung của Scenario 4**. Nếu không chốt ranh giới này, bạn sẽ bị kéo sang việc BE và trùng việc với Uyên.

---

## 3. Baseline đo được (27/11, trước khi sửa)

Branch `feat/pbi-048-comment-coalescing`, HEAD `179599e`.

| Hạng mục | Kết quả | Ghi chú |
|---|---|---|
| `pnpm --filter web test` | **89 file / 1035 test pass** (246 s) | Không tái hiện được lỗi Due Date “fail khi chạy chung” |
| `pnpm --filter @flowboard/api test` | **76 file pass / 12 skip**; 1025 test pass / 129 skip | 12 file skip là các `*.postgres.test.ts` (cần launcher disposable) |
| `pnpm --filter web lint` | 7 warning | Tất cả có sẵn trên `main` — **không log thành lỗi PBI-034** |
| CI (`ci-cd-staging.yml`) | api: lint→typecheck→test→pbi047→build; web: lint→typecheck→test→build | **Không chạy Playwright/e2e, không chạy k6** |

**Hệ quả cho AC4 “toàn bộ test xanh trên CI”**: hiện CI chỉ phủ unit/integration. Phần đa trình duyệt + responsive **không có cổng tự động** → phải có bằng chứng thủ công, và phải nói rõ điều này trong báo cáo để không bị hiểu là CI đã phủ hết.

---

## 4. WBS — việc cần làm (có ID để tick)

### C. Thu thập (AC1)

| ID | Việc | Owner | Output |
|---|---|---|---|
| C1 | Gom lỗi QA chéo Thứ Năm (Admin/Member/Observer trên Staging) | Cả nhóm | Danh sách thô |
| C2 | Gom kết quả k6 (p95, error rate, điểm nghẽn) | Tâm | Danh sách lỗi/điểm nghẽn |
| C3 | Gom phát hiện rà soát bảo mật (FE: token/env; Uyên: XSS; BE: Thắng) | Thắng, Uyên, Thuật | Danh sách finding |
| C4 | Chuẩn hoá thành Issue: 1 lỗi = 1 Issue, label `Critical/High/Medium`, bước tái hiện, assignee, môi trường | PO/Khang + người phát hiện | GitHub Issues |
| C5 | Chốt “danh sách chính thức” — nguồn duy nhất để đếm 100% | PO | Link tới filter/milestone |

**Quy ước nhãn**

| Nhãn | Nghĩa | Chặn phát hành? |
|---|---|---|
| `Critical` | Mất dữ liệu, không dùng được tính năng chính, lỗ hổng bảo mật | Có |
| `High` | Tính năng chính sai, crash, realtime hỏng, sai quyền | Có |
| `Medium` | Sai lệch UI/logic phụ, workaround được | Không |
| `Low` | Cosmetic, text, hiếm gặp | Không |

### F. Sửa lỗi (AC2)

| ID | Việc | Owner |
|---|---|---|
| F1 | Fix toàn bộ `Critical` | Người được assign |
| F2 | Fix toàn bộ `High` | Người được assign |
| F3 | Mỗi fix Critical/High kèm **test tái hiện** (đỏ trước, xanh sau) | Người fix |
| F4 | Trường hợp không tái hiện được bằng test tự động → ghi bằng chứng thủ công (video/ảnh/log) + lý do | Người fix |
| F5 | Rà lại: không có test nào bị sửa assertion để pass | Reviewer |

**Quy tắc bất biến khi sửa test**

- ❌ Không đổi `expect` cho khớp hành vi sai
- ❌ Không `skip` / `only` / `it.fails` để né lỗi
- ❌ Không nới timeout để che race condition
- ✅ Nếu test chỉ fail **khi chạy chung**: tìm nguyên nhân gốc — thường là 1 trong 4 nhóm:
  1. State module-level dùng chung (singleton, cache, biến `let` ngoài hàm)
  2. Fake timers không `vi.useRealTimers()` trong `afterEach`
  3. `localStorage` / `sessionStorage` rò giữa test
  4. Store Zustand không `setState` reset trong `beforeEach`
- ✅ Cách sửa đúng: cô lập state, không sửa assertion

### O. Tối ưu (AC3) — **BE, không phải phần của Thuật**

| ID | Việc | Owner |
|---|---|---|
| O1 | Thêm index theo truy vấn nóng từ k6 | Tâm |
| O2 | Chỉnh connection pool | Tâm |
| O3 | Chạy lại k6, so sánh trước/sau | Tâm |
| O4 | FE verify cảm nhận: mở board, mở `/notifications`, loadMore | Thuật (phụ) |

### R. Hồi quy (AC4)

| ID | Việc | Lệnh / cách | Kỳ vọng |
|---|---|---|---|
| R1 | Unit/integration FE | `pnpm --filter web test` | 89 file / 1035 test pass |
| R2 | Unit/integration BE | `pnpm --filter @flowboard/api test` | 76 pass / 12 skip |
| R3 | Typecheck + lint 2 app | `pnpm --filter web typecheck`, `pnpm --filter web lint`, tương tự api | 0 error, 7 warning cũ |
| R4 | Build | `pnpm --filter web build`, `pnpm --filter @flowboard/api build` | pass |
| R5 | Thủ công trên **Staging** | Đăng nhập → board → kéo thả → realtime 2 tab → đính kèm → chuông → tìm kiếm | Không lỗi |
| R6 | Đa trình duyệt trên Staging | Chrome / Edge / Firefox / WebKit | Ma trận Pass |
| R7 | Responsive | 360, 375, 768, 1440 | Không tràn/vỡ |

### B. Tồn đọng (AC5)

| ID | Việc | Owner |
|---|---|---|
| B1 | Lập danh sách known-issues (Medium/Low): mô tả, mức, lý do hoãn, workaround | PO + người phát hiện |
| B2 | Ghi rõ trong báo cáo phát hành: “Medium trở xuống không chặn release” | PO |

---

## 5. Kế hoạch theo giờ (Thứ Sáu 27/11)

| Giờ | Việc | ID |
|---|---|---|
| 08:30–09:00 | Chốt danh sách lỗi chính thức + phân loại | C1–C5 |
| 09:00–11:00 | Fix Critical trước, rồi High; mỗi fix kèm test | F1–F4 |
| 11:00–12:00 | Cross-browser 4 engine trên Staging | R6 |
| 13:00–14:00 | Responsive 320/375/768/1440 ở component rủi ro | R7 |
| 14:00–15:00 | Hồi quy tự động + thủ công | R1–R5 |
| 15:00–15:45 | Known-issues + viết báo cáo | B1–B2 |
| 15:45–16:00 | PR cuối, **Code Freeze 16:00** | — |
| Sau 16:00 | Giám sát deploy Prod + smoke test | — |

---

## 6. Gap analysis — chỗ AC/BDD chưa đủ để nghiệm thu

| # | Vấn đề | Ảnh hưởng | Đề xuất |
|---|---|---|---|
| G1 | BDD không liệt kê lỗi cụ thể, chỉ nói “100% lỗi Critical/High” | Không ai chứng minh được “100%” nếu không có danh sách chuẩn | Chốt C5: 1 filter GitHub làm nguồn duy nhất |
| G2 | “Cải thiện ít nhất 20%” không nêu chỉ số | Không đo được, dễ tranh cãi | Chốt: **p95 latency** của 3 endpoint nóng + error rate; ghi baseline trước/sau |
| G3 | BDD ghi “Safari” nhưng môi trường Windows | Không có Safari thật | Dùng WebKit của Playwright, ghi rõ “xấp xỉ, không phải Safari thật” |
| G4 | BDD chỉ nêu 360/1440 | Bỏ sót 320 (iPhone SE) và 768 (tablet) | Bổ sung 320/375/768, ghi rõ ngoài phạm vi BDD |
| G5 | AC4 “toàn bộ test xanh trên CI” nhưng CI **không chạy e2e/Playwright** | Dễ hiểu nhầm là đã phủ cross-browser | Ghi rõ trong báo cáo: cross-browser là bằng chứng thủ công |
| G6 | “Không sửa test cho pass giả” chưa nêu định nghĩa | Reviewer không có căn cứ từ chối PR | Dùng quy tắc bất biến ở mục 4.F |
| G7 | Baseline hiện tại **xanh toàn bộ** (1035 test FE, 1025 test BE) → lỗi “Due Date fail khi chạy chung” không tái hiện được | AC2 nhắc đến một lỗi không tồn tại ở thời điểm này | Ghi vào báo cáo: “không tái hiện trên HEAD `179599e`; nếu tái xuất hiện, xử lý theo 4 nhóm nguyên nhân” |
| G8 | BDD Scenario 1 (index/pool) nằm trong thẻ FE-heavy | Dễ bị hiểu là FE phải làm | Chốt ranh giới ở mục 2 |

---

## 7. Mẫu Issue (dùng cho C4)

```md
## [PBI-034][<Critical|High|Medium>] <Tiêu đề ngắn>

- **Môi trường**: <Staging/Prod> · <browser + version> · <viewport> · commit <sha>
- **Tài khoản/vai**: Admin / Member / Observer
- **Điều kiện**: <dữ liệu, trạng thái mạng, số thẻ>
- **Các bước tái hiện**:
  1.
  2.
- **Thực tế**:
- **Kỳ vọng**:
- **Tần suất**: <n>/<N> lần
- **Bằng chứng**: <ảnh/video/log/trace>
- **Người phụ trách**: <tên>
- **Ghi chú fix**: <PR link> · test tái hiện: <file:line>
```

---

## 8. Definition of Done của thẻ

- [ ] Mọi Issue `Critical`/`High` đóng, có PR + test tái hiện (hoặc bằng chứng thủ công kèm lý do)
- [ ] Không có test nào bị sửa assertion/skip để pass
- [ ] `web test` 89 file / 1035 test pass; `api test` 76 pass / 12 skip
- [ ] `typecheck` + `build` 2 app pass; lint không tăng warning
- [ ] Ma trận 4 engine trên Staging: Pass (hoặc bug đã log)
- [ ] Responsive 320/360/375/768/1440: không tràn/vỡ
- [ ] Light/Dark: không sai màu, đủ tương phản
- [ ] Danh sách known-issues (Medium/Low) đã công bố
- [ ] Báo cáo ghi rõ giới hạn: CI không phủ e2e/cross-browser

---

## 9. Câu hỏi cần chốt trước 09:00

1. Danh sách lỗi chính thức lấy từ đâu (filter/milestone nào)? — chặn C5
2. Ngưỡng “cải thiện 20%” tính trên chỉ số nào? — chặn O3
3. Có bắt buộc Safari thật (macOS) hay chấp nhận WebKit? — chặn G3
4. Ai review PR để xác nhận “không sửa test cho pass”? — chặn F5
5. Known-issues nộp ở đâu: `docs/` hay mục báo cáo chung của Khang? — chặn B1
