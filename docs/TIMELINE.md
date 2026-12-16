# Timeline phát triển AHN Social Square (AHN Orbit)

Dựng lại ngày 2026-11-09 từ hai nguồn:

- **Lịch sử chat với Claude Code**: 363 tin nhắn trong 33 ngày làm việc, từ 12/8 đến 9/11.
- **Git**: 114 commit trên `main`, và 116 decision trong [DECISIONS.md](DECISIONS.md). Số D-115 được giữ chỗ cho kế hoạch AI trả lời bình luận.

Cách đọc:

- Giờ trong chat đã đổi sang giờ Việt Nam (UTC+7). Commit lấy theo giờ commit.
- Có những ngày làm việc không commit, nên code của ngày đó nằm trong commit của ngày sau. Ví dụ: việc ngày 19/8 nằm trong commit 22/8, việc từ 5/10 đến 13/10 nằm trong commit `61e3cb9` ngày 14/10. Một số D-xxx vì thế được ghi muộn hơn ngày thảo luận.
- Mật khẩu, token và chuỗi kết nối từng dán vào chat **không** chép vào đây.

**Từ 9/11, file được ghi tiếp sau mỗi việc hoàn thành**, cùng commit với việc đó. Mỗi mục ghi: yêu cầu, việc đã làm, commit và D-xxx, sự cố nếu có, và việc còn mở. Mục "Việc còn mở" ở cuối file cũng được cập nhật theo.

---

## Tóm tắt các mốc

| Ngày | Mốc |
|---|---|
| trước 12/8 | Phase 1 làm được khoảng 60% (T1.1–T1.6, T1.8–T1.14), chưa có trong lịch sử chat này |
| 12/8 | Xong Phase 1 (T1.15–T1.19) |
| 13/8 | Commit đầu tiên. Deploy lên Vercel, worker lên Railway. **Đăng bài Facebook** với API thật |
| 14/8 | **Đăng bài Instagram**. Xong Phase 2, Phase 3 (analytics, report) và lên kế hoạch Phase 4 (AI) |
| 15–16/8 | Các vòng chạy tự động để đưa sản phẩm lên mức production, đối chiếu SRS, tạo OWNER-TODO |
| 17/8 | **TikTok** |
| 18/8 | Facebook/Instagram **Reels**, **Threads** |
| 18–19/8 | **LinkedIn**, **YouTube**, **Pinterest** |
| 22/8 | Cài đặt riêng cho từng nền tảng, sửa analytics |
| 21/9 | Tạo lại database production |
| 2/10 | Làm lại toàn bộ UI. Production sập vì database và Redis cũ bị xóa, phải dựng lại |
| 13/10 | Phân vai rõ, chuyển sang sidebar. Trang pháp lý cho Meta. Hộp thư Community |
| 16–21/10 | Hồ sơ **Meta App Review**: mô tả quyền, gọi API test, câu hỏi xử lý dữ liệu |
| 19–20/10 | Bình luận Instagram, gia hạn token, Community dạng từng bài |
| 23/10 | Tin nhắn riêng Facebook/Instagram (D-107) |
| 26–27/10 | AI tự trả lời tin nhắn (D-108) |
| 30/10 | Đổi tên thành **AHN Social Square**. **AI agent qua MCP** + Copilot "Squire". Sinh ảnh bằng AI. Trang test cho reviewer TikTok và YouTube |
| 31/10 | Hướng dẫn cho người mới, chế độ sandbox của Pinterest |
| 4/11 | **X (Twitter)** |
| 5/11 | **Bluesky**, xóa client/brand, mở giới hạn gói. Nộp Meta App Review lúc 14:24 |
| 6/11 | Kế hoạch AI trả lời bình luận |
| 9/11 | Sửa lỗi tài khoản bị báo mất kết nối (D-114). **Nâng gói thủ công** (D-116). Meta trả lời từ chối video `instagram_business_basic` |

---

## Giai đoạn 1 — Nền móng và MVP (12/8 – 22/8)

### 12/8 — Hoàn tất Phase 1

- Tiếp tục từ `docs/CLAUDE_HANDOFF.md`, lúc đó Phase 1 đã làm được khoảng 60%.
- Chốt hai quyết định:
  - Scheduler bỏ qua bài của tài khoản không còn ACTIVE, nhưng giữ bài lại để đăng sau khi kết nối lại (D-032).
  - Health probe dùng rate-limit riêng (D-031).
- **T1.15** Thông báo: chỉ trong app, chưa gửi email, nhưng email gắn thêm được sau mà không phải sửa lõi (D-033 → D-037).
- **T1.16** Portal cho client: một bề mặt riêng, không lọc lại endpoint của agency (D-038 → D-040).
- **T1.17** Dashboard agency và cảnh báo sức khỏe tài khoản (D-041, D-042).
- **T1.18** Platform admin: admin không phải siêu người dùng của tenant; mọi thao tác phải có lý do và được ghi audit (D-043 → D-046).
- **T1.19** Observability, tài liệu, E2E (D-047, D-048). **Xong Phase 1.**
- Buổi tối: sửa lỗi chạy local (webpack, `_not-found`, hydration).

### 13/8 — Lên production, đăng bài Facebook thật

- Đã có Meta app và Business Portfolio đã xác minh. Hỏi các bước để có MVP hoàn chỉnh.
- `4ab306c` commit đầu tiên. Build trên Vercel lỗi vì thiếu biến môi trường.
- Bỏ mock, chạy MVP thật với database, Redis và S3 thật.
- Firebase Auth và Sentry (`096c56c`, D-049, D-050 đăng nhập Google). Trang `/privacy-policy` (`d77ceb9`).
- Sửa lỗi đăng nhập production (`cee771f`): `NODE_ENV` đặt sai trên Vercel.
- Facebook Login (`765087a`, D-051: JS SDK chỉ trả về code, không trả token).
- Gỡ lỗi luồng bài viết: chuyển trạng thái 409, bài đã lên lịch không hiện trên calendar, luồng gửi client duyệt.
- Thêm **Publish now** bên cạnh lên lịch.
- Worker không nhận job:
  - chuyển Redis sang `noeviction`;
  - deploy worker lên Railway;
  - `/health` báo "no worker consuming", rồi sửa.
- Chuỗi 9 commit "fix post to facebook" (16:46–18:57), sau đó chuyển sang Instagram.
- 23:22 bắt đầu đăng bài Instagram (`b32a307`). Gặp lỗi scope `instagram_content_publishing`.

### 14/8 — Instagram, Phase 2, 3, 4

- **0h–3h, Instagram:**
  - đính kèm ảnh/video;
  - thêm **đăng nhập bằng username Instagram** (Business Login);
  - Reconnect không cập nhật trạng thái, lỗi `redirect_uri`;
  - tách **2 Meta app riêng** cho Facebook và Instagram;
  - tài khoản bị báo mất kết nối sau mỗi lần đăng.
  - Commit: chuỗi "fix post to instagram".
- Sáng: báo cáo nhanh cho sếp, hỏi lại các phase của dự án.
- 09:49 **Phase 2**, chạy liên tục, gom câu hỏi lại hỏi một lần: production task, activity feed, thư viện media (D-052 → D-055).
  - Quyết định: nâng Graph API lên **v25.0** trước Phase 3 (D-056). Không tự tạo pipeline task.
- 13:50 **Phase 3 — Analytics và report:**
  - T3.1–T3.4 với lịch lấy số liệu: backfill 30 ngày; bài dưới 7 ngày lấy mỗi 6 giờ, sau đó mỗi ngày; giữ dữ liệu 13 tháng (D-057 → D-059).
  - T3.5 Report và export (D-060 → D-062).
  - T3.6 Retention và dọn dẹp (D-063, D-064).
- 15:27 **Phase 4 — AI:**
  - gọi Gemini qua `fetch`, không dùng SDK (D-068);
  - 1 request = 1 credit, trial 50 credit/tháng (D-066);
  - từ cấm chỉ cảnh báo, không chặn.

### 15/8 – 16/8 — Các vòng chạy tự động và SRS

- 15/8: bốn đợt brief dài cho Claude tự đóng vai PO / kỹ sư / bảo mật / QA, đưa sản phẩm lên mức production (36 phase, 35 wave, wave A–T). Đây là nguồn của D-069 → D-084: menu theo ma trận quyền, dashboard theo vai trò, xác nhận thao tác phá hủy, ý tưởng → bản nháp, posting slot, tuần lịch…
- 16/8:
  - Gửi **SRS** và kiểm tra dự án đã đáp ứng chưa, rồi làm hết các chỗ còn thiếu.
  - Tạo file việc cần làm cho chủ dự án (sau thành [OWNER-TODO.md](OWNER-TODO.md)).
  - Làm UI cho QueueSlot, mục cuối của SRS §7.

### 17/8 — TikTok

- `1b69621`, `bbfc7e9` "Update all phase": ghi lại toàn bộ Phase 2–4 và các vòng tự động (D-052 → D-085).
- Checklist theo SRS, rồi bản tóm tắt tiếng Anh dạng bảng cho sếp.
- Sửa lỗi Instagram: lần đăng đầu luôn lỗi, đăng lại thì được.
- **TikTok** (D-086):
  - file xác minh domain, redirect URI, client key;
  - lỗi `non_sandbox_target` trong sandbox;
  - thêm **ngắt kết nối tài khoản**;
  - lỗi định dạng video;
  - chấp nhận đăng chế độ riêng tư vì app chưa được TikTok audit.
  - Khoảng 15 commit.
- Sửa ô alt text (lưu sau mỗi ký tự), thêm nút lưu cài đặt TikTok.

### 18/8 — Reels, Threads, LinkedIn

- Kiểm tra fps khi tải video lên (`39d43ca`).
- Video lên Facebook Reels và Instagram Reels (D-087).
- **Threads** (D-088; `ddc4fcb`, `75ce27f`): các URL callback, lỗi video timeout khi đăng.
- Bắt đầu **LinkedIn**.

### 19/8 — LinkedIn, YouTube, Pinterest

- LinkedIn (D-089), **YouTube** (D-090), **Pinterest** (D-091). Code nằm trong commit `2fdb057` ngày 22/8.

### 22/8 — Cài đặt riêng từng nền tảng, AI, analytics

- Khi chọn nhiều nền tảng, mỗi nền tảng hiện đúng phần cài đặt của nó (D-092).
- AI sinh nội dung lỗi vì model Gemini đã bị khai tử (D-093).
- Script thuyết trình demo.
- Analytics trống: tìm ra bốn nguyên nhân (D-094). Like và comment không thuộc Page Insights (D-095).
- Commit `2fdb057` "add AI feature", `be1eb06`, `5624634` "fix analytic".

---

## Giai đoạn 2 — Tạm dừng, sự cố hạ tầng (21/9)

### 21/9

- Đăng nhập production lỗi 500 ở `/api/v1/auth/session`.
- Tạo **database mới**, đồng bộ schema.
- Sửa start command của worker trên Railway thành `node apps/worker/dist/index.js`.

---

## Giai đoạn 3 — Làm lại UI và mở rộng tính năng (2/10 – 15/10)

### 2/10 — Làm lại UI, production sập

- Làm lại toàn bộ UI bằng OpenUI và skill Frontend Design (`c4ef65d`, D-096).
- Chuyển `.env` sang Docker local.
- Thêm `/api/health` và `/health/deep` để biết biến môi trường nào đang lỗi (`4fb5f44`, `0a3eabf`, D-097).
- Production không đăng nhập được:
  - project Supabase và Redis Cloud cũ đều đã bị xóa;
  - host `db.*.supabase.co` chỉ có IPv6, nên phải dùng pooler.
  - Dựng lại DB và Redis, redeploy Railway.

### 5/10 – 9/10 — Nhóm tính năng tiếp theo

- 5/10: liệt kê các tính năng có thể làm tiếp, chia nhóm. Nhóm 0 đã xong trên production; bắt đầu Nhóm 1: hướng dẫn setup (D-098), chuyển quyền sở hữu tổ chức (D-099)…
- 9/10: kiểm tra bài trước khi đăng, hiện thông tin media và yêu cầu media của từng nền tảng (D-100).

### 13/10 – 15/10 — Phân vai và Community

- 13/10:
  - Ba vai trò (agency, client, admin), mỗi vai có cổng đăng nhập riêng, sidebar bên trái, thông báo qua lại giữa các vai (D-101).
  - Trang **Privacy Policy, Data Deletion, Terms of Service** để kết nối Meta production.
  - Phân tích khoảng cách so với Buffer. Hộp thư **Community** (D-102).
- 14/10: `61e3cb9` "upgrade" (D-098 → D-102). Sửa lỗi trang Community, giảm khoảng trống hai bên (`6522bc4`).
- 15/10:
  - Nội dung co giãn theo màn hình (`3ce200e`).
  - URL chuyển hướng cho Instagram Business Login.
  - Khuyên **không nộp** oEmbed Read, Marketing API Access Tier, `instagram_manage_messages`.

---

## Giai đoạn 4 — Meta App Review, bình luận, tin nhắn (16/10 – 27/10)

### 16/10 — User guide và hồ sơ quyền Meta

- User guide `.docx` bằng tiếng Việt, rồi bản tiếng Anh.
- Đưa tin nhắn Instagram vào kế hoạch, làm sau khi Meta go-live.
- Soạn mô tả để nộp cho các quyền:
  - `instagram_manage_comments`, `instagram_content_publish`;
  - `instagram_business_manage_insights`, `_manage_comments`, `_content_publish`, `_basic`;
  - `instagram_basic`;
  - `pages_read_user_content`, `pages_manage_posts`.
- Mục tiêu: lấy **Advanced Access** để go-live.

### 19/10 — Bình luận Instagram, Redis đầy

- Mô tả thêm cho `pages_show_list`, `pages_manage_engagement`, `threads_*`, `business_management`, `read_insights`, `pages_read_engagement`. Cấu hình sản phẩm TikTok (Login Kit, Content Posting).
- `904d6c3` "upgrade facebook feature":
  - bình luận Instagram (D-103);
  - nút làm mới có thời gian chờ (D-104);
  - **gia hạn token Business Login**, trước đó token hết hạn sau 60 ngày mà không ai gia hạn (D-105).
- Publish now lỗi 500 vì Redis đầy. Phải xóa sạch dữ liệu test trong Redis; lệnh này anh tự chạy vì công cụ chặn. Commit `095b39b`, `48c78fd` "fix worker".

### 20/10 — Gọi API test cho Meta, carousel, tự duyệt bài nội bộ

- Meta báo "0/1 lệnh gọi API" cho từng quyền. Viết script gọi API test (`meta-review-calls.ts`), chạy với 3 cặp app id/secret mới.
- Chạy migration `20261013000000_social_comments` trên production.
- Community hiển thị theo từng bài, giống giao diện Facebook/Instagram (`f0792b2`). Sửa lỗi trả lời bình luận Facebook làm tài khoản bị ngắt kết nối.
- Trả lời bảng câu hỏi xử lý dữ liệu của Meta.
- Góp ý từ người dùng về carousel → làm đến hết mức P2: tải nhiều file cùng lúc, kéo thả sắp xếp, vùng thả file, bộ đếm slide.
- Bài nội bộ theo phương án B: người viết được tự duyệt bài nội bộ (D-106). Chạy migration trên production.

### 21/10 — YouTube, LinkedIn, Pinterest; Railway bị tạm dừng

- Thêm biến môi trường cho key YouTube, LinkedIn, Pinterest.
- Điền form xét duyệt của LinkedIn, Google OAuth và ToS. Thử kết nối YouTube để quay video demo cho Google (`b44ecda` "add Youtube").
- Chạy lại API test cho Meta; còn thiếu hai quyền bình luận, chạy tiếp cho đủ. Soạn hướng dẫn cho reviewer của Meta.
- Railway hết trial, không redeploy được, phải chuyển sang tài khoản Railway mới.

### 22/10 — Tìm chỗ chạy worker khác

- Điền form developer của Pinterest.
- Railway lỗi. So sánh các lựa chọn: miễn phí, VPS DigitalOcean, gói Hobby của Railway (chạy 3 worker được không).
- Viết vài câu tiếng Anh giải thích cho sếp worker làm gì.

### 23/10 – 24/10 — Tin nhắn riêng

- 23/10: kế hoạch trả lời tin nhắn trên các nền tảng có API, rồi làm luôn, đăng ký với Meta sau. Tin nhắn riêng Facebook/Instagram và webhook (D-107, `e567dc3`). Chạy migration production.
- 24/10:
  - Bài YouTube báo PUBLISHED nhưng không thấy trên kênh → hiện URL bài trong trang chi tiết.
  - Soạn giải trình scope `youtube.upload` cho Google (dưới 100 chữ).

### 26/10 – 27/10 — AI trả lời tin nhắn

- 26/10: AI trả lời tin nhắn khi không có người trực, dựa trên tài liệu admin cung cấp và Gemini, có đủ ràng buộc về thông tin nhạy cảm và đạo đức (D-108, `0012cc7`). Anh chốt:
  - tin nhắn ghi rõ "Phản hồi tự động từ AI Assistant";
  - tạm dùng API miễn phí.
- 27/10:
  - Chạy migration production.
  - Worker trên Railway hết RAM.
  - Redis báo `OOM … maxmemory`: viết script `redis-trim` để soi và dọn các nhóm key lớn (DLQ, job maintenance lặp).
  - Hỏi điều gì xảy ra khi 2 worker cùng chạy một repo.
  - Lỗi build Prisma trên Railway.
  - Tin nhắn Messenger không về web (webhook). AI không tự trả lời. Soạn nội dung cơ sở tri thức về AHN Media.
  - Commit `9c956d7` "add message", `f094971`, `a482f63`, `5ace125`.

---

## Giai đoạn 5 — AHN Social Square: AI agent và nền tảng mới (29/10 – 6/11)

### 29/10 — Redis riêng, CI

- Redis báo "max number of clients reached" → chuyển sang **Redis riêng trên Railway**.
  - Giảm một nửa số kết nối Redis của worker (`279ef85`).
  - AI Assistant xử lý từng cuộc hội thoại một (`2a620dc`).
- AI Assistant có mục riêng trên dashboard (`8796f77`).
- CI GitHub đỏ hết → sửa cấu hình CI và MinIO (`a8eb88f`, `e841d98`, `039d7fc`).

### 30/10 — Ngày nhiều việc nhất (16 commit)

- Google trả lời yêu cầu xác minh: phải xin quyền hẹp nhất. → Trang test `/review/youtube` có mã truy cập (`40e6006`).
- **Đổi tên sản phẩm thành AHN Social Square** (`7a13ac1`). Tên nội bộ `@orbit/*` giữ nguyên.
- **AI agent qua MCP** hành động thay một người và không bao giờ vượt quyền người đó (D-109; `20e04b9`, `d81a58c`, `228683e`).
  - Copilot được dùng ở gói Free trong giai đoạn dev và test.
  - Chạy migration production.
  - Connector cho Claude (`b9b43ea`), hướng dẫn kết nối từ ChatGPT.
- Copilot thành bong bóng chat ở góc dưới phải, đặt tên **Squire** (`7142277`, `d85bdea`).
- **Sinh ảnh bằng AI** để dùng trong bài (D-110, `2ff26f5`).
- 16:21 quy tắc mới: **anh tự push, Claude chỉ commit**.
- TikTok trả hồ sơ vì icon app không khớp favicon:
  - làm trang chủ công khai và icon AHN Social Square (`b1cb2db`);
  - trang test `/review/tiktok` có mã truy cập từ trang chủ (`672d618`, `644dcd9`);
  - thêm scope `video.upload` (`e943b29`).

### 31/10 — Onboarding, Pinterest

- Tour hướng dẫn cho người mới (spotlight, overlay, các bước), đi theo đúng quy trình: client → brand → kết nối → ý tưởng → bài → thống kê (`94d96ac`, `4c3fe63`).
- Bổ sung thông tin cho hồ sơ xác minh YouTube.
- Pinterest không đăng được:
  - lỗi quyền app không còn làm tài khoản bị hạ trạng thái;
  - **chế độ sandbox** cho app còn ở Trial;
  - bắt buộc chọn board;
  - xin thêm scope cho board riêng tư.
  - Commit `59e13d1` → `8caf007`.
- Deploy worker trên Railway bị kẹt ở trạng thái queued.

### 2/11

- Mọi redirect OAuth (Facebook, TikTok…) đều lỗi → trang production luôn chuyển về host của `APP_URL`, để callback tìm thấy cookie (`c357fc6`).

### 4/11 — X (Twitter), đổi tên

- Điền form developer của X. **Provider X**: đăng bài và analytics, gia hạn credential trước khi dùng (D-111, `31a6f2c`).
  - Sửa OAuth state (`c5b6e57`).
  - X hết credit → lỗi billing không retry và chỉ rõ chỗ cần xem (`9bcd9a0`).
  - Chi phí cho mỗi bài đăng.
- Đổi tên agency, client, brand ngay tại chỗ (`391c7df`).
- Kết nối trên trình duyệt Android chỉ mở app → cho phép hoàn tất trong trình duyệt (`b445b9f`).

### 5/11 — Bluesky, mở giới hạn gói

- Nút đăng xuất ở mọi màn hình (`017834f`).
- Owner và Admin xóa được client và brand (`58f7618`).
- **Bluesky** qua atproto OAuth (D-112, `6d5d7ae`). Chạy migration production (`b01db93`).
- **14:24 nộp Meta App Review.**
- Mở giới hạn gói cho các tổ chức hiện có vì đang dùng nội bộ (D-113, `28536fc`). Migration **chưa chạy** trên production.
- Bài X bị từ chối → chỉ poll media khi X báo đang xử lý (`a6f3efc`).
- Đăng lại bài lỗi không còn bắt chọn lại nền tảng (`6d7b8d0`).

### 6/11 — X, Railway, kế hoạch trả lời bình luận

- Lỗi từ X luôn ghi rõ là X từ chối và vì sao (`62551cc`).
- Railway không deploy commit mới, vẫn chạy commit lúc làm Bluesky. Mỗi lần đăng lỗi giờ ghi lại worker được build từ commit nào (`f0a3c69`).
- Kế hoạch **AI trả lời bình luận công khai** theo loại bình luận và nội dung bài ([COMMENT-AUTO-REPLY-PLAN.md](COMMENT-AUTO-REPLY-PLAN.md), `9cb7e34`, giữ số D-115).

---

## Giai đoạn 6 — Ổn định và thương mại hóa (9/11)

### 9/11

- Giữ đăng nhập: vào trang đăng nhập khi chưa đăng xuất thì vào thẳng dashboard (`6882fb8`).
- Tìm mọi nguyên nhân khiến tài khoản bị báo mất kết nối, tham khảo cách Buffer xử lý. Chỉ báo mất kết nối khi đúng là mất (D-114, `0dddf7b`).
- Có 3 project Railway cùng deploy repo này → khuyên giữ **một worker duy nhất**.
- **Nâng gói thủ công** (D-116, `c2bc484`, `044e1ac`):
  - Owner xin nâng gói trong Settings → Plan;
  - AHN thu tiền;
  - platform admin duyệt ở `/admin/plans`.
  - Bảng gói hiện là bản mẫu, chưa có giá.
- 13:20 anh push cả ba commit trên lên `origin/main`.
- Meta từ chối video của `instagram_business_basic`: chưa quay đủ luồng đăng nhập, cấp quyền và hiển thị profile. Đã soạn kịch bản quay lại và ghi chú cho người duyệt.
- Dựng timeline này (`c967632`). Từ đây file được ghi tiếp sau mỗi việc.

### 10/11

- **Yêu cầu:** sau khi đăng, nếu tài khoản bị ngắt kết nối thì bài vẫn phải giữ tên tài khoản đã đăng, không được mất hẳn và hiện "No accounts selected".
- **Nguyên nhân:**
  - Ngắt kết nối chỉ xóa mềm tài khoản. Nhưng khi kết nối lại cùng nền tảng, tài khoản cũ được đưa vào danh sách chờ chọn. Nếu không tick lại, nó bị **xóa hẳn**.
  - Khóa ngoại `Cascade` xóa theo các bản đăng (PostVariant) của bài đã đăng, kèm số liệu và bình luận.
  - Ngoài ra, ô "Publish to" của bài viết chỉ liệt kê tài khoản còn kết nối.
- **Đã sửa** (D-117):
  - Tài khoản có lịch sử (bài đăng, số liệu) không bao giờ bị xóa hẳn. Nếu không được chọn lại, nó trở về trạng thái đã ngắt kết nối. Áp dụng cho cả web lẫn tác vụ dọn dẹp của worker.
  - Worker xét "bỏ dở" theo `updatedAt`, không theo `connectedAt` nữa.
  - Trang bài viết hiện tài khoản đã ngắt kết nối, vẫn được tick, kèm nhãn "Disconnected". Bỏ chọn được, nhưng không chọn lại được.
  - Lưu lựa chọn tài khoản không còn lỗi vì một tài khoản bài đang nhắm tới đã bị ngắt kết nối.
- **Không cần migration.** Commit có đổi `apps/worker/`, nên Railway sẽ deploy lại worker khi push.
- **Kiểm tra:** typecheck, lint, 1678 unit test, build web đều đạt. Đã viết 2 test integration mới nhưng chưa chạy local (`.env` trỏ production).
- Những bài **đã mất** bản đăng trước bản sửa này không khôi phục được từ app, chỉ còn trong backup database.
- **Phát hiện thêm, chưa sửa:** chạy luồng kết nối cho brand khác sẽ chuyển một tài khoản **đang hoạt động** sang brand đó, kể cả khi không chọn nó.
- Meta từ chối video của `pages_read_user_content`, cùng lý do với `instagram_business_basic`.
  - Đọc lại tài liệu Meta (Screen Recordings, Common Mistakes, trang của quyền này). Soạn kịch bản quay lại: đăng nhập Facebook từ trạng thái đã đăng xuất → chọn Page → cấp quyền → bình luận của **người khác** hiện trong Community → số đếm trong Analytics.
  - Bản mô tả đã nộp có 2 câu sai với code:
    - ghi "PDF reports", trong khi hệ thống chỉ xuất CSV;
    - ghi "xóa bình luận khi client ngắt kết nối", trong khi code không xóa.
  - Đã sửa hai câu này trong các bản soạn sẵn ở OWNER-TODO §1b và §1e.

### 11/11

- **Yêu cầu:** đổi website sang domain mới `ahnsocialsquare.site`; sửa các trang test và tài liệu theo.
- **Kiểm tra trên production:**
  - `ahnsocialsquare.site` chuyển sang `www.ahnsocialsquare.site`, rồi app lại chuyển về `www.anhoi.co`.
  - Nghĩa là `APP_URL` trên Vercel vẫn là domain cũ, hoặc đã đổi nhưng chưa redeploy.
- **Đã sửa:**
  - Code không ghi cứng domain: các trang reviewer `/review/tiktok`, `/review/youtube` và mọi redirect URI đều lấy từ `APP_URL`.
  - Cập nhật domain trong `.mcp.json`, test (`canonical-host`, `mcp`), comment, và tài liệu TIKTOK-REVIEW, GOOGLE-VERIFICATION, OWNER-TODO, AGENT-MCP-PLAN.
  - Thêm test: trang mở trên domain cũ được chuyển sang domain mới.
- **Checklist chuyển domain:** OWNER-TODO §0. Thứ tự: đăng ký URL mới ở Firebase, Meta, TikTok, Google, LinkedIn, Pinterest, X và S3 CORS → đổi `APP_URL` trên Vercel và Railway → redeploy.
- **Sau khi đổi:** mọi người phải đăng nhập lại; Bluesky phải kết nối lại vì client id đổi; connector MCP phải thêm lại.
- **Hỏi:** chuyển S3 từ AWS sang Railway Bucket được không? → **Được**, kèm điều kiện:
  - Railway Bucket tương thích S3, có presigned URL và CORS. Lưu trữ $0.015/GB-tháng, egress miễn phí.
  - Nhưng không có backup tự động, và bị khóa truy cập khi hết trial hoặc vượt hard limit.
  - Code phải sửa trước: production đang cấm `S3_ENDPOINT`; AWS SDK 3.1108 mặc định gắn checksum, dễ làm hỏng presigned PUT trên hệ S3-compatible.
  - Tài liệu Railway không xác nhận Range GET và DeleteObjects (app dùng cả hai), phải test trước khi chuyển.
  - Khuyên: làm sau khi xong đổi domain, và khi tài khoản Railway đã lên gói trả phí. Đang chờ anh quyết.
- **Quyết định:** Railway đang ở gói Hobby; chuyển bucket về project `disciplined-warmth`, nơi đã có worker và Redis. **Đã sửa code** (D-118):
  - production nhận `S3_ENDPOINT` của bucket bên ngoài, vẫn chặn endpoint local;
  - ngoài AWS, SDK chỉ gửi checksum khi bắt buộc;
  - sửa lỗi `S3_FORCE_PATH_STYLE=false` bị đọc thành `true`;
  - worker ghi host storage vào log lúc khởi động;
  - script `move-bucket.ts` (`check`, `cors`, `copy`, `compare`).
  - Kiểm tra: typecheck, lint, 1684 unit test đều đạt. Chưa chạy được với bucket thật, vì bucket chưa tạo.
  - Các bước chuyển: OWNER-TODO §0b. **Push code trước rồi mới đổi biến**, nếu không worker cũ sẽ không khởi động được.
- **Lỗi:** đăng TikTok báo "The platform rejected this post".
  - Không đọc được log production: connector AHN Social Square mất kết nối, Railway CLI không trả kết quả.
  - Tìm ra bằng cách so sánh request: trang review (chạy được) gửi `brand_content_toggle` và `brand_organic_toggle`, sản phẩm thì không. Tài liệu TikTok ghi `brand_content_toggle` là **bắt buộc** khi Direct Post, nên TikTok trả `invalid_param`.
  - **Đã sửa** (D-119):
    - luôn gửi hai trường này, mặc định `false`;
    - thêm phần khai báo nội dung thương mại và dòng Music Usage Confirmation vào cài đặt TikTok trong trình soạn bài;
    - chặn trước hai tổ hợp TikTok không cho phép;
    - lỗi TikTok chưa có câu giải thích riêng giờ hiện nguyên văn mã và lý do của TikTok.
  - Kiểm tra: typecheck, lint, 1690 unit test (6 mới) đều đạt. **Chưa xác nhận trên production**: nếu vẫn lỗi, thông báo mới sẽ ghi rõ TikTok nói gì.
- **Yêu cầu:** thêm tìm kiếm, lọc và sắp xếp cho danh sách bài viết.
  - **Tìm** theo tiêu đề và nội dung, không phân biệt hoa thường.
  - **Lọc** theo trạng thái, nền tảng, client và brand. Client chỉ thấy các trạng thái được phép xem; danh sách brand thu hẹp theo client đã chọn.
  - **Sắp xếp:** lịch đăng gần nhất (mặc định như cũ), mới nhất, cũ nhất, sửa gần đây, đăng gần đây.
  - Mỗi cách lọc có URL riêng, gửi được cho đồng nghiệp. API `GET /posts` nhận cùng các tham số.
  - Có dòng đếm kết quả, trạng thái "No posts match" kèm nút xóa lọc, và một trang hiện tối đa 100 bài.
  - **Sửa 2 lỗi có sẵn:**
    - người chỉ có quyền một số client chọn lọc một client vẫn thấy tất cả, vì điều kiện quyền ghi đè lên bộ lọc;
    - tài khoản client lọc theo trạng thái thì bị bỏ qua.
    - Ngoài ra, id client/brand sai định dạng trên URL trước đây làm trang lỗi; giờ bị bỏ qua.
  - Kiểm tra: typecheck, lint, 1705 unit test (15 mới), build web đều đạt. Chưa xem được giao diện thật.
- **TikTok lần 2:** sau khi push, thông báo lỗi mới hiện đúng lý do: "TikTok rejected this post (invalid_params): The chunk size is invalid". Phần khai báo thương mại đã qua; lỗi giờ nằm ở bước upload video.
  - Nguyên nhân: tài liệu TikTok ghi chunk "5–64 MB" mà không nói MB nào. Code hiểu là MiB, nên gửi nguyên file tới 64 MiB và chia chunk 67.108.864 byte cho file lớn hơn — vượt 64 MB nếu TikTok tính MB thập phân.
  - **Đã sửa** (bổ sung D-119): chia chunk 10.000.000 byte theo đúng ví dụ của TikTok; file dưới 20 MB gửi nguyên; chunk cuối 10–20 MB. Worker giờ giữ tối đa khoảng 20 MB trong RAM thay vì tới 128 MB. Thêm mã `invalid_params`.
  - Kiểm tra: typecheck, lint, 1708 unit test đều đạt.
  - **Commit chỉ đổi `packages/`, nên Railway sẽ không tự deploy worker.** Sau khi push phải bấm Deploy Latest Commit.
- **Domain đã chuyển:** `APP_URL` trên production giờ là `www.ahnsocialsquare.site`; `www.anhoi.co` tự chuyển sang domain mới.
- **Trang test TikTok** báo lỗi `redirect_uri` khi kết nối.
  - Code dựng đúng `https://www.ahnsocialsquare.site/review/tiktok/callback`, nhưng URI này **chưa đăng ký** trong TikTok Developer Portal.
  - `client_key` bắt đầu bằng `sbaw`, tức là app **Sandbox**, nên phải thêm URI ở phần Sandbox.
  - Không cần sửa code. Việc của anh: OWNER-TODO §0, bước 1.
- Soát lại bản ghi chú nộp TikTok:
  - thiếu giải thích scope `video.upload`, dù trang test có xin và có bước "Send to my TikTok inbox";
  - đã thêm, sửa tên nút cho đúng ("Disconnect and revoke access") và rút gọn còn 979 ký tự kể cả mã truy cập;
  - lưu ở TIKTOK-REVIEW.md, mã truy cập để dạng placeholder.
- Soạn lý do nộp lại TikTok (dưới 120 ký tự): "Moved to ahnsocialsquare.site, icon matches the site favicon, and a test page lets reviewers try every requested scope."
- **YouTube bị ngắt kết nối:** không đọc được log worker (không có quyền vào Railway; Vercel chỉ giữ log 1 giờ), nên tìm nguyên nhân trong code (D-120).
  - Từ D-114, kênh chỉ bị coi là hỏng khi Google từ chối chính refresh token (`invalid_grant`).
  - **Nguyên nhân 1, đã sửa:** trang test `/review/youtube` dùng chung OAuth client với sản phẩm, và nút Disconnect của nó **thu hồi token ở Google**. Google thu hồi cả quyền của tài khoản đó với app, nên kênh cùng tài khoản Google trong sản phẩm chết theo. Giờ Disconnect chỉ bỏ phiên, giống sản phẩm.
  - **Nguyên nhân 2, việc của anh:** app Google Cloud còn ở chế độ **Testing** thì refresh token chết sau 7 ngày. Phải chuyển Publishing status sang In production.
  - Thông báo lỗi giờ giữ nguyên lời Google và nêu các nguyên nhân, để biết kênh rớt vì đâu.
- **Yêu cầu:** xóa bài, và chọn nhiều bài để thao tác cùng lúc trong danh sách.
  - Mỗi bài có ô chọn, kèm "Select all"; khi có bài được chọn thì hiện các nút **Duplicate**, **Cancel**, **Delete**.
  - Xóa và Cancel có hộp xác nhận. Chỉ hiện những thao tác người xem có quyền; tài khoản client không thấy ô chọn.
  - API mới `POST /posts/bulk`: mỗi bài được kiểm tra quyền và quy tắc như khi thao tác từng bài (bài đã đăng không xóa được, cancel đi qua state machine), và trả kết quả theo từng bài.
  - Bài bị từ chối được liệt kê kèm lý do và vẫn được chọn sẵn; bài của tổ chức khác coi như không tồn tại.
  - Xóa bài đang lên lịch là an toàn: worker không nhận đăng bản ghi đã xóa.
  - Kiểm tra: typecheck, lint, 1716 unit test (7 mới) đều đạt. Chưa xem được giao diện thật.
- Soạn lại kịch bản quay và bản mô tả cho `pages_read_user_content`, dùng domain mới, và lưu vào file mới [META-APP-REVIEW.md](META-APP-REVIEW.md) để các lần nộp sau dùng chung.
  - Nhắc trước khi quay: domain mới phải được đăng ký ở Meta và Firebase, nếu không cả người duyệt cũng không đăng nhập được.

### 12/11

- **YouTube lại mất kết nối.** Không đọc được nguyên nhân thật: trình duyệt mất kết nối trước khi tôi đọc được trang Accounts, log worker ở Railway không truy cập được, và Vercel chỉ giữ log 1 giờ.
  - Tra tài liệu Google và cách Buffer/Hootsuite xử lý: Google chỉ hủy refresh token khi app ở chế độ Testing (7 ngày), người dùng thu hồi quyền, token 6 tháng không dùng, vượt 100 token cho mỗi tài khoản, hoặc do chính sách phiên đăng nhập của Workspace. Các nền tảng khác không giữ được token đã bị hủy; họ cho người dùng tự bấm Refresh/Reconnect. Phía kỹ thuật, AHN Social Square đã làm như họ.
  - **Đã cải thiện:** trang Accounts giờ hiện, dưới dòng lỗi của tài khoản cần kết nối lại, ai đã đánh dấu, lúc nào và bản build worker nào (lấy từ audit log, chỉ hiện cho Owner/Admin).
    - Nếu là worker không ghi build, tức worker cũ (trước 6/11) vẫn đang chạy, trang sẽ nói rõ.
    - Nếu kênh YouTube rớt đúng khoảng 7 ngày sau khi kết nối, trang chỉ thẳng ra nguyên nhân: app Google còn ở chế độ Testing.
  - Kiểm tra: typecheck, lint, 1722 unit test (6 mới), build web đều đạt.
- **Meta `pages_manage_posts`:** dùng chung video với `pages_read_user_content` được, nếu video quay tới cảnh bài hiện trên Page thật ("View on Facebook").
  - Sửa bản mô tả: câu "không gì lên Page trước khi client duyệt" không đúng với workspace nội bộ (D-106); việc duyệt chỉ nhắc như tính năng đi kèm.
  - Lưu vào META-APP-REVIEW.md.
- **Meta `pages_show_list`, `pages_read_engagement`, `read_insights`:** dùng chung video Facebook, thêm 4 cảnh có chú thích riêng (danh sách Page, Accounts "Active · checked", View on Facebook, Analytics). Soạn mô tả cho từng quyền, khớp với các endpoint code thật sự gọi; lưu vào META-APP-REVIEW.md.
- **Video `read_insights` không dùng được** (người dựng video báo lại): trang Analytics chỉ hiện chỉ số Page đã bị Meta bỏ, toàn bộ là "No longer provided". Tìm ra 3 lỗi chồng nhau (D-121):
  - worker xin cả lô chỉ số Page trong một lệnh gọi, Meta từ chối cả lô nên **chưa ngày nào lưu được** chỉ số Page;
  - trang Analytics không hiện số liệu cấp Page;
  - chỉ số Page đã bị bỏ lọt vào số liệu của từng bài.
  - **Đã sửa:**
    - lô bị từ chối thì xin từng chỉ số một; đọc đúng giá trị theo ngày;
    - bỏ hai chỉ số dạng bảng (city/country);
    - trang Analytics có bộ lọc **Account** và phần **Pages and profiles**;
    - phần tổng ẩn các chỉ số Meta đã bỏ.
  - Sửa bản mô tả `read_insights` (chỉ còn 4 chỉ số Page, "totals only") và `pages_show_list` (bỏ "and picture", vì danh sách Page không có ảnh).
  - Kiểm tra: typecheck, lint, 1726 unit test (4 mới), build đều đạt.
  - **Worker phải deploy tay**; số liệu Page có sau lần đọc hằng ngày kế tiếp.
- **Nút "Refresh figures"** trên trang Analytics (D-122): đọc số liệu Page và số liệu bài ngay, không phải đợi lịch của worker.
  - Server chỉ xếp job cho worker, web không tự gọi Meta.
  - Mỗi tổ chức bấm tối đa 1 lần mỗi 5 phút; tối đa 50 tài khoản và 50 bài gần nhất, chỉ trong phạm vi người bấm được xem.
  - Quyền: `report:generate`.
  - Meta vẫn có thể báo số liệu Page trễ tới một ngày; thông báo sau khi bấm nói rõ điều này.
  - Kiểm tra: typecheck, lint, 1730 unit test (4 mới), build đều đạt. Thay đổi chỉ ở web.
- **Meta trả về `instagram_basic`** (video không khớp). Soạn kịch bản quay chung cho các quyền Instagram, lưu vào META-APP-REVIEW.md:
  - Một video cho bốn quyền `instagram_business_*` (basic, content_publish, manage_comments, manage_insights): đăng nhập Instagram → cấp quyền → tài khoản hiện ra → đăng bài → trả lời bình luận (Check now) → Analytics.
  - Khuyên **gỡ** `instagram_basic`, `instagram_content_publish`, `instagram_manage_comments` khỏi bản nộp: chúng thuộc luồng kết nối qua Facebook Page, mà màn hình kết nối không còn mở, nên không có gì để quay.
  - Viết mô tả `instagram_business_basic` (trước đây chỉ có trong chat). Sửa mô tả `content_publish` (câu "không gì lên trước khi client duyệt", "audit log client xem được"), `manage_comments` (cụm audit log) và `manage_insights` (sai tên quyền, câu "client xem trong portal").
- **Use case nhắn tin của Meta — nộp quyền nào:** soát theo code D-107. Nộp `pages_messaging`, `pages_manage_metadata` (Messenger) và `instagram_business_manage_messages` (Instagram, use case riêng). Human Agent để đợt sau. Không nộp Business Asset User Profile Access, `instagram_manage_messages` và các quyền quảng cáo/marketing. Bảng đầy đủ ở OWNER-TODO §7.
  - Chưa nộp được ngay: tin nhắn đang tắt (`META_MESSAGING_ENABLED`), nên `pages_messaging` và `pages_manage_metadata` chưa có lệnh gọi API nào.
- **Mô tả `instagram_business_manage_messages`** (lưu ở META-APP-REVIEW.md): hộp thư cho người thật trả lời, chỉ trả lời trong 24 giờ, không nhắn trước; nói rõ AI Assistant tùy chọn và dữ liệu gửi sang Gemini; cách lưu và xóa tin nhắn theo trang Privacy Policy.
  - Câu "dùng gói Gemini trả phí" chỉ đúng sau khi chuyển gói; nếu chưa thì bỏ đoạn AI và không bật AI cho Instagram.
- **Mô tả `pages_manage_metadata` và `pages_messaging`** (lưu ở META-APP-REVIEW.md):
  - `pages_manage_metadata`: chỉ dùng để đăng ký webhook `messages`, `message_echoes`, `feed`; không đổi cài đặt Page.
  - `pages_messaging`: đọc hội thoại, trả lời kiểu RESPONSE trong 24 giờ, không nhắn trước, không dùng message tag; AI Assistant tùy chọn.
- **Ô "Test and reproduce" của Messenger:** các bước cho người duyệt (nhắn Page AHN DEV TEST qua m.me bằng tài khoản Facebook Tester → Community → Messages → trả lời → thấy trong Messenger) và 5 việc phải xong trước khi nộp (bật tin nhắn, kết nối lại Page trong tổ chức demo, tài khoản Facebook thật có vai Tester, tắt AI cho brand đó, username Page).


### 16/11

- **Tìm ra nguyên nhân thật khiến YouTube mất kết nối trong vòng một ngày (D-123).** Anh gửi câu trả lời của Google (chế độ Testing, `access_type=offline`, `prompt=consent`, tự refresh token). Code đã có đủ cả bốn, nên tôi kiểm tra xem lúc kết nối thực sự lưu gì.
  - **Lỗi:** adapter YouTube gắn cho mỗi kênh một credential **chỉ có access token**. Refresh token và hạn dùng nằm ở chỗ khác, mà luồng kết nối không lưu. Access token hết hạn sau 1 giờ, không có gì để làm mới, và lần kiểm tra sức khỏe kế tiếp đánh dấu kênh cần kết nối lại.
  - LinkedIn bị y hệt: không lưu hạn dùng và refresh token, nên không cảnh báo trước ngày thứ 60.
  - **Đã sửa:** mỗi kênh/Page nhận đủ credential (refresh token, hạn dùng). Kênh YouTube ghi đúng các quyền Google đã cấp.
  - **Vẫn phải làm:** kết nối lại từng kênh YouTube một lần (kênh cũ không có refresh token), và chuyển app Google Cloud sang *In production* (Testing làm refresh token hết hạn sau 7 ngày).
  - Kiểm tra: typecheck, lint, 1733 unit test (3 mới) đều đạt. Thay đổi ở `packages/providers`; có hiệu lực khi Vercel deploy bản web.
- Anh đã push, kết nối lại YouTube và đưa app Google lên production (Google đã duyệt). Kiểm tra qua connector: kênh "Pinlo" **Active**, không lỗi, lần kiểm tra gần nhất 08:35 (giờ VN). Danh sách quyền của kênh giờ theo đúng thứ tự Google trả về (`youtube.readonly` trước `youtube.upload`), mà chỉ code mới (D-123) mới ghi như vậy, nên credential đang dùng là bản lưu kèm refresh token. Không đọc trực tiếp được bảng `SocialCredential` (production chặn đọc); đã đưa anh câu SQL chỉ đọc để tự xác nhận.
- **Xác nhận YouTube tự làm mới token sau khi kết nối lại.** Lần kiểm tra sức khỏe lúc 12:35 (giờ VN), hơn 3 giờ sau khi access token từ lần kết nối lại hết hạn, gọi YouTube thành công: kênh vẫn **Active**, không lỗi. Danh sách quyền đổi thứ tự (`youtube.upload` trước `youtube.readonly`). Bước kiểm tra sức khỏe chép danh sách này từ credential đang lưu, mà credential chỉ được ghi lại khi kết nối hoặc khi làm mới token, nên worker đã làm mới bằng refresh token ít nhất một lần. Còn lại một mốc: nếu lần kết nối lại diễn ra **trước** khi app Google lên production, refresh token đó vẫn theo hạn 7 ngày của chế độ Testing (khoảng 23/11).


### 17/11

- **Chia bài dài thành thread trên X, Threads và Bluesky (D-124).** Trước đây chữ dài hơn giới hạn (X 280, Bluesky 300, Threads 500) bị chặn, bài không ra khỏi bản nháp được.
  - **Cách dùng:** trong "Per-account text", tick **Split into a thread when the text is too long** cho từng tài khoản. Bài tự chia ở chỗ xuống đoạn, rồi cuối câu, rồi khoảng trắng; mỗi phần có số thứ tự `1/3`. Composer hiện trước từng phần sẽ đăng. Ảnh nằm ở bài đầu; hashtag và link ở bài cuối. Tối đa 10 bài.
  - **Không đăng trùng:** mỗi phần được ghi lại ngay khi lên. Lỗi giữa chừng thì lần thử lại (tự động hoặc bấm tay) đăng tiếp từ phần còn thiếu. Thông báo lỗi nói rõ "3 of 5 posts … are live". Nếu chữ đã sửa sau khi một phần đã lên thì từ chối đăng, để không tạo thread thứ hai.
  - **Threads đang tắt:** đăng bài trả lời trên Threads cần quyền `threads_manage_replies`, mà app chưa xin. Bật bằng cờ `THREADS_REPLIES_ENABLED` sau khi thêm quyền vào app Threads (OWNER-TODO). X và Bluesky dùng được ngay.
  - Kiểm tra: typecheck đạt; toàn bộ unit test đạt, trong đó 44 test mới. Lint báo 1 lỗi ở `packages/storage/src/convert.ts`, thuộc phần chuyển ảnh đang làm dở bên ngoài, không nằm trong thay đổi này.
- **Hoàn thiện và commit tính năng chuyển ảnh (D-125)**, phần đang làm dở chưa commit trong repo. PNG/WebP giờ được tự chuyển sang JPEG cho Instagram và TikTok, không còn bị chặn trong composer.
  - **Sửa 3 lỗi trước khi commit:** worker trên Railway không có `sharp` (mọi lần chuyển ảnh sẽ hỏng và bị nuốt lỗi; bài được duyệt rồi mới hỏng lúc đăng); `sharp` được import bằng tên biến, nên trên Vercel cũng sẽ không tìm thấy; bản JPEG đã chuyển không bị xóa khi khách xóa ảnh gốc.
  - Lỗi lint (`any`) đã hết. Lần chuyển ảnh hỏng trong worker giờ có log.
  - Cùng đợt: URL gõ trong caption Instagram/TikTok không còn bị báo "Links are not supported" (hai nền tảng vẫn nhận, chỉ là không bấm được).
  - Kiểm tra: typecheck, lint đạt; 1784 unit test đạt, gồm test chuyển ảnh thật bằng `sharp`.
- **Nút "Check now" ở Community không đọc được bình luận nào.** Phát hiện từ log worker anh gửi (`engagement jobs require a postVariantId`). Nút này tạo một job cho mỗi *tài khoản*, còn worker chỉ nhận job theo từng *bài*, nên mọi job bị từ chối rồi thử lại vô ích. Bình luận vẫn về nhờ lần quét 15 phút, chỉ riêng nút bấm tay là vô tác dụng.
  - **Đã sửa:** nút tạo một job cho mỗi bài đã đăng trong 14 ngày (giống lần quét), chỉ trong các tài khoản người bấm được phép xem, tối đa 100 bài mỗi lần bấm. Phần tin nhắn vẫn theo tài khoản như cũ.
  - Integration test của nút cố ý không kiểm tra hình dạng job, nên lỗi lọt qua; test đó cần DB nên không chạy được ở máy này. Đã chạy typecheck, lint và unit test.
- **Bài Threads bị từ chối lúc 14:53 (07:53 UTC): chưa rõ lý do cụ thể.** Log worker: Threads trả `code 100`, `subcode 4279004`, "Invalid parameter" sau 15.6 giây (lúc tạo container, khi Threads tải media). Tài liệu Meta và các bên tích hợp đều không ghi nghĩa của subcode này.
  - **Vì sao không thấy lý do:** Meta gửi kèm câu giải thích cho người dùng (`error_user_title`, `error_user_msg`), nhưng code khai báo mà không đọc. Giờ câu đó hiện trên dòng attempt khi bài bị từ chối vì nội dung hoặc media, và mọi trường hợp đều được ghi vào attempt và log (cả câu kỹ thuật của Meta). Áp dụng chung cho Facebook, Instagram và Threads.
  - **Sửa lỗi đếm ký tự Threads:** bước kiểm tra chỉ đếm phần chữ, trong khi adapter gửi chữ + hashtag, nên bài 490 ký tự kèm hashtag lọt qua rồi bị Threads trả về. Thêm `text.hashtagsInText`; Threads đếm chữ + hashtag vào giới hạn 500 (link vẫn đi dạng thẻ, không tính). Adapter gửi đúng chuỗi đã đếm.
  - Bước tiếp: sau khi push, thử đăng lại bài; dòng attempt sẽ hiện câu Threads giải thích. Kiểm tra: typecheck, lint, 1787 unit test đạt.
- **Đã tìm ra nguyên nhân bài Threads bị từ chối: carousel tạo trước khi ảnh con xử lý xong.** Sau khi deploy bản sửa trên, lần thử lại hiện câu của Threads: *"Invalid Carousel Children: The children with IDs … are invalid, nonexistent, or expired."* (`code 100`, `subcode 4279004`).
  - **Lỗi:** adapter tạo từng container con (mỗi ảnh/video) rồi tạo ngay container carousel. Threads xử lý mọi container bất đồng bộ, kể cả ảnh, nên container con còn đang xử lý bị coi là không hợp lệ. Instagram không bị vì tải ảnh ngay khi tạo.
  - **Đã sửa:** chờ từng container con `FINISHED` rồi mới tạo carousel. Mọi lần chờ dùng chung một hạn 50 giây tính từ lúc bắt đầu đăng, nên không bao giờ chạm mốc 60 giây của worker. Id container con được ghi lại trước khi chờ; lần thử lại chờ tiếp đúng các container đó. Container con nào hỏng thì báo rõ "item 2 of 3" kèm lý do của Threads.
  - Kiểm tra: typecheck, lint, 1790 unit test đạt (3 test mới cho carousel).
- **Chia thread: chỉ cắt khi hết câu, và bật mặc định.** Theo yêu cầu của anh:
  - Chỉ cắt sau `.` `!` `?` `…` (hoặc chỗ xuống dòng/đoạn), lấy nhiều câu trọn vẹn nhất vừa một bài. `:` và `;` không tính là hết câu. Chỉ khi một câu dài hơn cả một bài mới cắt ở khoảng trắng.
  - Ô "Split into a thread" **tick sẵn** cho X, Bluesky (và Threads khi đã bật). Chữ vượt giới hạn tự chia; bỏ tick thì chặn như trước. Bài ngắn không bị ảnh hưởng. Tài khoản Threads chưa có quyền trả lời chỉ bị chặn khi bài thực sự phải chia.
  - **Threads vẫn chưa có ô này** vì cờ `THREADS_REPLIES_ENABLED` đang tắt (cần quyền `threads_manage_replies`; xem OWNER-TODO).
  - **TikTok:** "Post it" vốn đã là mặc định. Không chọn sẵn Public và không tick sẵn Comment/Duet/Stitch: quy định UX bắt buộc của TikTok cấm cả hai, và app đang trong đợt TikTok duyệt (D-126).
- **Đánh số `1/3, 2/3…` thành tùy chọn bật/tắt.** Dưới ô "Split into a thread" có thêm ô **Number the posts (1/3, 2/3…)**, tick sẵn. Bỏ tick thì các bài trong thread không có số và dùng trọn giới hạn ký tự. Lưu theo từng tài khoản (`platformOptions.threadNumbering`); bước kiểm tra, composer và worker cùng đọc một chỗ nên chia giống nhau. Kiểm tra: typecheck, lint, toàn bộ unit test đạt (3 test mới).
- **Sửa từng bài trong thread.** Dưới phần xem trước có nút **Edit posts**: mỗi bài thành một ô riêng, chuyển chữ qua lại giữa các bài, thêm hoặc bớt bài; **Save posts** để lưu. Có bộ đếm ký tự cho từng bài.
  - Lưu ngay trong chữ riêng của tài khoản đó, mỗi bài cách nhau một dòng `---`, nên khách duyệt thấy đúng các bài sẽ đăng, bài đã duyệt bị khóa như mọi nội dung khác, và không cần migration.
  - Sau khi sửa tay, mỗi bài đăng đúng như đã viết (cộng số thứ tự nếu bật). Bài nào dài quá giới hạn thì bị chặn và báo đúng số bài, không tự chia tiếp.
  - **Split automatically again** giữ nguyên chữ đã sửa và quay về chia tự động. Tắt chia thread cũng vậy; không bao giờ đăng ra chữ `---`.
  - Kiểm tra: typecheck, lint, 1804 unit test đạt (7 test mới). Chưa xem được giao diện thật ở máy này.


### 18/11

- **Tài khoản của chính AHN: đăng hoặc lên lịch thẳng từ bản nháp, bỏ bước duyệt (D-127).** Ở workspace nội bộ (không có khách hàng, đánh dấu "Internal"), ô "Next step" của bài nháp giờ hiện ngay **Schedule** và **Publish now**; nút "Submit for internal review" không còn hiện cạnh đó. Workspace của khách hàng vẫn như cũ.
  - Một endpoint mới `POST /posts/{id}/publish-direct` chạy đúng các bước cũ theo thứ tự: submit → duyệt (ghi rõ người duyệt, kèm ghi chú "Approved on publishing…") → lên lịch hoặc đăng ngay. Không thêm quyền mới, không thêm trạng thái mới: mỗi bước vẫn qua máy trạng thái như trước.
  - **Ai được dùng:** đúng người làm được tất cả các bước bằng tay. Tác giả bài trong workspace nội bộ được lên lịch nhưng không được đăng ngay. Đăng ngay vẫn cần quyền `post:publish_now` (Owner, Admin, Account Manager).
  - Mọi điều kiện được kiểm tra **trước** bước đầu tiên (workspace nội bộ, bài đang là nháp, đủ quyền từng bước, giờ lên lịch hợp lệ, nội dung hợp lệ). Thiếu điều kiện nào thì bài giữ nguyên ở bản nháp. Không gửi thông báo "cần duyệt" cho các bước đi qua.
  - Kiểm tra: typecheck, lint, 1816 unit test đạt (12 test mới cho luồng này). Chưa xem được giao diện thật ở máy này.
- **Chuyển các workspace đang có tài khoản kết nối thành Internal.** Không chạy từ máy này: đây là thay đổi dữ liệu production. Đã đưa anh hai cách: bỏ tick "Client approves posts" ở Settings → Clients (có kiểm quyền và ghi audit), hoặc câu SQL giới hạn trong tổ chức AHN (không ghi audit). Bài đang chờ khách hàng duyệt (`CLIENT_REVIEW`) giữ nguyên trạng thái, cần xử lý tay.
- **TikTok: bắt buộc chọn "Who can see this" trước khi đăng hoặc lên lịch.** Trước đây chỉ composer cảnh báo; server chỉ kiểm board của Pinterest, nên bài TikTok vẫn lên lịch được (kể cả qua nút đăng thẳng mới) rồi mới hỏng lúc đăng.
  - **Server chặn:** thiếu lựa chọn này là lỗi trong mục Checks, chặn gửi duyệt, lên lịch, đăng ngay, đăng thẳng và thao tác của agent AI. Dùng cùng hàm với composer, nên áp dụng luôn cho made-for-kids của YouTube, board và ảnh bìa của Pinterest, và phần khai báo quảng cáo của TikTok. Bài gửi sang TikTok để hoàn tất ở app ("Send to TikTok…") không cần chọn.
  - **Composer nhắc:** ô "Next step" khóa các nút đi tiếp, hiện "Choose these before publishing or scheduling" kèm tên tài khoản còn thiếu và link "Go to platform settings".
  - Bài đã lên lịch từ trước mà thiếu lựa chọn này không bị đổi; nó vẫn hỏng lúc đăng như trước.
- **"Per-account text" hiện cả nền tảng:** tab và nhãn ô chữ giờ ghi dạng "AHN - Threads".
  - Kiểm tra: typecheck, lint, 1820 unit test đạt (4 test mới cho phần chặn).


### 19/11

- **TikTok: "Who can see this" mặc định Everyone (Public)** theo quyết định của anh (D-126, sửa đổi). Bài "Post it" chưa chọn gì sẽ đăng công khai; panel hiện sẵn "Everyone (Public)" và không còn bắt chọn. Ba ô Allow comments/duets/stitches vẫn để trống.
  - Tài khoản TikTok không cho đăng công khai (tài khoản riêng tư): panel yêu cầu chọn, adapter từ chối kèm lý do trước khi gửi.
  - Rủi ro anh đã chấp nhận: quy định TikTok yêu cầu không có giá trị mặc định nên đợt duyệt có thể không đạt; khi app chưa qua audit, TikTok từ chối mọi bài công khai.
  - Kiểm tra: typecheck đạt; test TikTok và bài đăng đạt (các test cũ về "bắt buộc chọn" đã sửa theo hành vi mới).
- **Thread: chia cả ảnh/video theo từng bài (D-124).** Mỗi bài trong thread có attachment riêng, không còn dồn hết vào bài đầu.
  - **Tự động:** ảnh vượt giới hạn một bài sẽ chuyển sang bài kế tiếp theo thứ tự (X: 8 ảnh thành 4 + 4 thay vì báo lỗi; video/GIF trên X đứng riêng một bài).
  - **Chỉnh tay:** dưới mỗi bài trong khung xem trước có danh sách attachment, mỗi mục có ô chọn "Post N" để chuyển sang bài khác. Lưu trong `platformOptions.threadMedia`, không cần migration.
  - Kiểm tra số lượng, video đứng riêng, không trộn loại theo từng bài, báo đúng số bài. X, Bluesky, Threads đều đăng media kèm đúng bài trả lời.
  - Kiểm tra: typecheck, lint, 1835 unit test đạt (17 test mới).
- **Thread: chọn số bài (D-124).** Ô **Number of posts** trong "Per-account text", mặc định Auto (ít bài nhất mà vẫn cắt ở chỗ hết câu).
  - Chỉ hiện các số bài **khả thi** với đoạn văn và giới hạn của nền tảng đó. Số ít hơn mức tối thiểu khi cắt ở chỗ hết câu được ghi chú "some end mid-sentence". Ví dụ đoạn 1.946 ký tự trên Threads: Auto là 5 bài; chọn được 4 (có bài cắt giữa câu, các bài dài 479/492/494/494) đến 10; không có lựa chọn 3.
  - Khi chọn số bài: cắt giữa câu ít nhất có thể, rồi chia cho các bài dài đều nhau.
  - Sửa chữ làm số bài đã chọn không còn khả thi: bài bị chặn kèm thông báo khoảng hợp lệ, không âm thầm đổi.
  - Kiểm tra: typecheck, lint, 1842 unit test đạt (7 test mới).
- **Số bài: không bao giờ cắt giữa câu.** Theo yêu cầu của anh, ô "Number of posts" chỉ đưa ra các số bài mà mọi bài đều kết thúc ở chỗ hết câu; bỏ các lựa chọn "some end mid-sentence". Với đoạn văn Threads ở trên: chọn được 5–10, không còn 4. Muốn cắt ở chỗ khác thì dùng "Edit posts". Câu nào dài hơn cả một bài thì không có lựa chọn số bài (chỉ Auto). Kiểm tra: typecheck, lint, 1843 unit test đạt.
- **Số bài: cho chọn tới số bài ít nhất có thể, cố gắng cắt ở chỗ hết câu** (quyết định cuối của anh, thay dòng trên). Ô "Number of posts" giờ bắt đầu từ số bài ít nhất mà đoạn văn vừa (1.946 ký tự trên Threads: 4; ~600 ký tự: 2; ~1.200 ký tự: 3). Hệ thống cắt giữa câu ít nhất có thể, rồi chia đều; bài nào phải cắt giữa câu thì người dùng tự chỉnh bằng "Edit posts" (gợi ý dưới ô chọn nói rõ). Auto vẫn luôn cắt ở chỗ hết câu. Kiểm tra: typecheck, lint, 1843 unit test đạt.
- **Thread dừng giữa chừng không còn bị tính là thất bại (D-124).** Sự cố anh gửi: thread 5 bài trên Threads đăng xong bài 1 rồi dừng ("Paused the thread after post 1 of 5…"), attempt hiện **Failed**. Lần dừng bị tính như một lần retry (mất 1 trong 4 lượt, chờ 30s → 2m → 8m), nên thread dài có thể mất hàng chục phút hoặc kết thúc FAILED trong khi bài đầu đã lên.
  - Dừng **sau khi đã đăng được ít nhất một bài trong lần chạy đó** thì không tốn lượt retry, và chạy tiếp sau 2 giây. Lần chạy chưa đăng được bài nào thì vẫn retry như cũ, nên thread n bài dừng miễn phí tối đa n − 1 lần, không thể lặp vô hạn.
  - Bài trả lời mà Threads chưa xử lý xong container (hoặc X chưa xử lý xong media) cũng được tính là dừng miễn phí nếu đã có tiến triển.
  - Threads lưu lại container của bài trả lời đang chờ (`pendingReply`), lần sau dùng lại đúng container đó thay vì tạo mới và chờ lại từ đầu. Chỉ dùng lại khi đúng thread, đúng vị trí bài, đúng bài cha.
  - Threads kiểm tra trạng thái container sau 1, 1, 2, 3 rồi mỗi 5 giây, thay vì cố định 5 giây.
  - Trang Publishing hiện attempt đó là **Continued**, kèm dòng "Nothing to do — the next posts follow automatically". Không cần migration.
- **Ảnh trong thread được chia đều cho các bài (D-124, sửa lại).** Anh báo: Threads dồn cả 5 ảnh vào bài đầu, các bài trả lời không có ảnh. Nguyên nhân: cách cũ xếp ảnh vào bài đầu cho tới khi đầy, mà Threads cho tới 20 ảnh một bài. Giờ ảnh chưa được xếp tay được chia đều theo thứ tự: 5 ảnh cho 5 bài thì mỗi bài 1 ảnh; 7 ảnh cho 3 bài thì 3 + 2 + 2. Ảnh đã chuyển tay sang bài nào vẫn giữ nguyên. Video/GIF trên X vẫn đứng riêng một bài.
  - Kiểm tra cho cả hai mục: typecheck, lint, 1860 unit test đạt (17 test mới, 2 test cũ sửa theo cách chia mới).

### 22/11

- **LinkedIn: sửa lỗi không kết nối được sau khi được duyệt Development tier của Community Management API.** Đối chiếu docs LinkedIn (li-lms-2026-11), có ba lỗi chặn trong code và một lỗi che mất nguyên nhân:
  - **Xin sai scope:** code xin `openid profile`, nhưng hai scope này thuộc sản phẩm "Sign in with LinkedIn using OpenID Connect", không thuộc Community Management API. LinkedIn từ chối luôn cả màn hình đồng ý nên không thể kết nối. Giờ chỉ xin `w_organization_social r_organization_social rw_organization_admin`, đều thuộc Community Management API. Bỏ luôn `w_member_social` vì chỉ kết nối page, không đăng thay cá nhân.
  - **Gọi BATCH_GET:** bảng giới hạn của Development tier ghi "All APIs with BATCH_GET: No API calls allowed", mà bước đọc tên page lại dùng batch, nên dù qua được bước đồng ý vẫn lỗi. Giờ đọc từng page một theo id số (tối đa 25 page). Đọc tên lỗi thì page vẫn được hiện, tên là "LinkedIn page {id}".
  - **Vai trò:** nhận cả `CONTENT_ADMINISTRATOR` (tên trong danh sách vai trò của LinkedIn) bên cạnh `CONTENT_ADMIN`. Một người có hai vai trò trên cùng page thì page chỉ hiện một lần.
  - **Kiểm tra sức khỏe kết nối:** đọc vai trò qua `organizationAcls` thay vì đọc chi tiết page, vì đọc chi tiết page đòi quyền ADMINISTRATOR, nên content admin bị báo lỗi oan. Trước đây còn gửi URN đã encode vào đường dẫn, trong khi LinkedIn nhận id số.
  - **Lỗi bị che:** khi nền tảng từ chối, callback ghi log là "cancelled" mà không kèm `error_description`, rồi đưa về trang chủ, nơi không hiện gì. Giờ log có lý do của nền tảng. Người dùng được đưa về trang connect với thông báo cố định: đã huỷ, bị nền tảng từ chối (có hướng dẫn riêng cho LinkedIn), hoặc đăng nhập được nhưng không đọc được page. Áp dụng cho mọi nền tảng.
  - Việc của anh: ở *Auth* trong LinkedIn developer portal, redirect URL phải đúng `https://www.ahnsocialsquare.site/api/v1/social/oauth/linkedin/callback`, và phần OAuth 2.0 scopes phải có đủ ba scope trên. OWNER-TODO đã cập nhật, kèm giới hạn của Development tier (100 call mỗi người, 500 call mỗi app mỗi ngày; không có BATCH_GET; 12 tháng để lên Standard).
  - Kiểm tra: typecheck, lint, 1866 unit test đạt (6 test mới).

### 23/11

- **Bài đăng không bao giờ bị bỏ quên ở "Scheduled"/"Publishing" (D-128).** Anh báo bài LinkedIn luôn ở Schedule, kèm log "publishes claimed but never finished": 11 bản đăng kẹt ở PUBLISHING, cũ nhất từ 20/11 (4 bài nhiều tài khoản: 20/11 13:09, 20/11 16:25, 22/11 17:30, 22/11 17:31).
  - **Kẹt vì worker dừng giữa chừng:** khi Railway deploy hoặc worker crash, job được trả lại sau khoảng 1 phút. Lúc đó claim chưa đủ 15 phút nên job tưởng có worker khác đang chạy và thoát im lặng, để bài kẹt ở PUBLISHING mãi. Giờ job hẹn chạy lại ngay sau khi claim hết hạn (không tốn lượt retry), rồi tiếp quản và đối soát với nền tảng.
  - **Job dọn dẹp chỉ ghi log:** giờ nó xếp lại vào queue từng bài kẹt. Engine hỏi nền tảng trước: bài đã lên thì đánh Published, chưa biết thì chờ người xem lại. Bài chưa lên mà đã trễ quá 2 giờ thì cũng chờ người xem lại, không tự đăng muộn. 11 bài đang kẹt sẽ được xử lý ở lần chạy đầu tiên sau khi deploy.
  - **Worker thiếu cấu hình nền tảng:** trước đây bài đứng ở "Scheduled" mãi mà không có lý do. Giờ bài được đánh Failed, kèm dòng "LinkedIn isn't set up on the publishing service yet, so nothing was sent", và gửi thông báo. Cấu hình xong thì bấm Retry là đăng được.
  - Nguyên nhân riêng của LinkedIn chưa xác nhận được (không đọc được DB production và log Railway). Hai khả năng: worker trên Railway thiếu `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET`, hoặc worker còn chạy code LinkedIn cũ nên kiểm tra sức khỏe đánh tài khoản là "Needs reconnect", và scheduler bỏ qua bài của tài khoản đó. Đã gửi anh câu SQL chỉ đọc để xác nhận.
  - Kiểm tra: typecheck, lint, 1871 unit test đạt (5 test mới). Test tích hợp của engine đã sửa theo hành vi mới nhưng chưa chạy (cần Postgres/Redis local).
- **Nguyên nhân bài LinkedIn "luôn ở Schedule" (D-128, phần 2).** Log Railway anh gửi: worker đã có LinkedIn (`providers registered` có `LINKEDIN`), nên không phải thiếu biến môi trường. Nhưng sweep có `due 4, enqueued 0, duplicate 3`.
  - Khi đăng lỗi có thể retry, engine trả bài về SCHEDULED và để queue tự retry. Hết 4 lượt (hoặc gặp lỗi không retry được) thì queue bỏ job, nhưng **không có gì đánh bài là FAILED**. Scheduler thì không xếp lại cùng một lần đăng, và bỏ qua post đã sang PUBLISHING. Vậy là bài đứng "Scheduled" mãi.
  - Sửa: trước khi giao lỗi cho queue, processor ghi lại kết cục. Nếu còn chạy lại thì ghi `nextAttemptAt`; nếu queue sắp bỏ cuộc thì đánh bài **Failed** kèm lý do lần cuối (ví dụ "Publishing gave up after 4 attempts. The platform was unreachable.") và có nút Retry.
  - Job dọn dẹp (5 phút một lần) tìm bài SCHEDULED có job im lặng quá 10 phút sau `nextAttemptAt`: còn kịp giờ thì xếp lại; trễ quá 2 giờ thì đánh **Failed** (`PUBLISH_STALLED`, "Publishing stopped before this went out"), anh bấm Retry để đăng. Bài đang chờ rate limit hoặc backoff không bị đụng. Job của lịch cũ (bài đã đổi lịch) không bao giờ được chạy lại.
  - Sau khi deploy, bài LinkedIn hiện tại và 3 bài "duplicate" sẽ chuyển sang Failed kèm lý do trong vòng 5 phút. Lý do thật của lần đăng LinkedIn thất bại sẽ hiện ở thẻ Attempts của bài.
  - Kiểm tra: typecheck, lint, 1882 unit test đạt (11 test mới).
- **Nguyên nhân gốc: worker chỉ có 1 kết nối DB.** Log anh gửi: `could not record what happens next to a publish` với lỗi Prisma P2024 "Timed out fetching a new connection from the connection pool (connection limit: 1)". Bài LinkedIn `01a2043a…` ở PUBLISHING, post vẫn APPROVED, job `attemptCount 0` và không có attempt nào.
  - Giải thích: `DATABASE_URL` trên worker là URL pooler của Supabase có `connection_limit=1` (hợp với Vercel). Worker chạy 8 bài đăng song song cộng các sweep, mà chỉ có 1 kết nối, nên truy vấn chờ quá 10 giây thì lỗi. Bài nhận claim xong không đọc được dữ liệu, và trả claim cũng không được, nên kẹt PUBLISHING mà chưa từng gọi tới LinkedIn.
  - Sửa: thêm biến `DATABASE_CONNECTION_LIMIT` để đặt pool riêng cho từng process, không cần sửa `DATABASE_URL` (vốn chứa mật khẩu). Chỉ phần query của URL được viết lại, phần có mật khẩu giữ nguyên từng byte. Worker giờ báo lỗi `the database pool is too small for this worker` ngay khi khởi động nếu pool nhỏ hơn số bài đăng song song + 2.
  - **Việc của anh:** đặt `DATABASE_CONNECTION_LIMIT=10` trên service worker ở Railway (không đặt trên Vercel). Sau khi worker khởi động lại, job dọn dẹp sẽ tự tiếp quản bài kẹt và đối soát với LinkedIn.
  - Kiểm tra: typecheck, lint, 1887 unit test đạt (5 test mới).

### 26/11

- **Gửi thông báo quan trọng vào Slack, và email từ `socialsquare@ahnmedia.com` (D-129).** Anh yêu cầu gửi tin vào Slack khi bài đã lên lịch được đăng (kèm URL), khi lịch bị hủy, khi đăng lỗi (kèm lý do)…, và gửi email cho người dùng từ `socialsquare@ahnmedia.com`.
  - **Ba loại thông báo mới:** bài đã đăng (mỗi bài một tin khi đăng xong, kèm link bài trên từng tài khoản; ghi rõ nếu chỉ lên được một phần), bài đã lên lịch bị hủy, bài bị gỡ khỏi lịch về nháp. Tin hủy/gỡ ghi tên người làm, lấy từ audit log. Hủy một bài chưa từng lên lịch thì không báo.
  - **Đăng lỗi có lý do cụ thể:** thông báo lấy câu báo lỗi của lần đăng cuối (như trong thẻ Attempts), không chỉ câu chung theo mã lỗi.
  - **Slack theo từng organization:** Settings → **Notifications** (chỉ Owner/Admin). Dán URL Incoming Webhook của Slack; hệ thống gửi thử một tin trước khi lưu. Chọn loại tin muốn gửi: bài đã đăng, đăng lỗi, không xác định được kết quả, lịch bị hủy, bị gỡ khỏi lịch, tài khoản cần kết nối lại. URL được mã hóa, không bao giờ hiện lại (chỉ hiện 4 ký tự cuối), và chỉ chấp nhận `https://hooks.slack.com/services/…`. Tiêu đề bài được escape nên một bài tên `<!channel>` không ping cả kênh. Nếu Slack từ chối hẳn webhook (bị xóa, kênh archive), hệ thống ngừng gửi và trang Notifications báo lý do.
  - Gửi qua queue `slack` riêng, mỗi lần một tin (Slack cho khoảng 1 tin/giây mỗi webhook), tự retry khi Slack lỗi hay bị rate limit. Lưu trong `Organization.settings`, **không cần migration**.
  - **Email:** người gửi mặc định là `AHN Social Square <socialsquare@ahnmedia.com>`. Ba loại mới cũng được gửi email, nhưng chỉ tới tác giả, người được giao và người đã lên lịch bài, không gửi cho mọi người có quyền. Email vẫn chỉ bật khi có `RESEND_API_KEY`.
  - **Việc của anh** (OWNER-TODO, mục "Bật email và Slack"): verify domain `ahnmedia.com` trong Resend; đặt `RESEND_API_KEY` và `EMAIL_FROM=socialsquare@ahnmedia.com` trên cả Railway và Vercel; tạo Slack app có Incoming Webhook rồi dán URL vào Settings → Notifications.
  - Kiểm tra: typecheck, lint, 1941 unit test đạt (54 test mới). Chưa chạy được test tích hợp (Docker không chạy; có thêm 1 test tích hợp cho người nhận). Chưa gửi tin Slack thật, chưa xem trang Settings → Notifications.

### 30/11

- **Bài Instagram báo "The platform rejected this post" nhưng thật ra là token bị thu hồi (D-130).** Anh đăng một bài lên Threads, X và Instagram: Threads và X lên được, Instagram báo nội dung bị từ chối, gợi ý "Edit the post". Log worker anh gửi có `reason: Error validating access token: The session has been invalidated because the user changed their password…`, tức là kết nối Instagram đã bị Meta hủy (đổi mật khẩu hoặc Meta reset phiên vì lý do bảo mật), nội dung không có vấn đề gì.
  - **Nguyên nhân:** tài khoản kết nối bằng Instagram Login (`graph.instagram.com`) phân loại lỗi chỉ theo HTTP status, mà Meta trả lỗi token chết (mã 190) bằng HTTP 400. Vì vậy lỗi bị hiểu thành lỗi nội dung, health check không được gọi nên tài khoản vẫn hiện "Active", và mã lỗi, subcode, trace id của Meta bị bỏ mất.
  - **Sửa:** lỗi từ `graph.instagram.com` giờ đi qua cùng bảng mã lỗi Meta như Facebook. Token chết được báo đúng là cần kết nối lại, và health check sẽ tự đánh dấu tài khoản.
  - **Theo yêu cầu "nên log luôn reason ra":** mỗi lần đăng lỗi giờ lưu lý do của nền tảng (đã xóa chuỗi giống token). Thẻ Attempts hiện thêm dòng "The platform said: …" kèm mã lỗi, subcode và trace id. Thông báo đăng lỗi (in-app, email, Slack) cũng kèm câu đó.
  - **Việc của anh:** vào Settings → Accounts, kết nối lại tài khoản Instagram đó, rồi bấm Retry cho bài.
  - Kiểm tra: typecheck, lint, 1950 unit test đạt (9 test mới; 2 test Instagram đã chạy thử với code cũ và fail đúng như mong đợi). Chưa xem giao diện thẻ Attempts.

- **Thông báo ghi kèm tên nền tảng (bổ sung D-129).** Anh báo thông báo chỉ ghi tên tài khoản mà không ghi nền tảng, kể cả thông báo chuyển về ClickUp. AHN Social Square không gửi thẳng vào ClickUp, nên tin trong ClickUp đi qua email hoặc Slack. Hai kênh này dùng chung một đoạn chữ, nên sửa một chỗ là đủ cho cả hai.
  - Mọi thông báo có nhắc tài khoản giờ ghi nền tảng trước: "Black Friday sale did not publish to **Instagram (AHN Media)**". Áp dụng cho đăng lỗi, không xác định được kết quả, tài khoản cần kết nối lại hoặc đã kết nối lại, tin nhắn mới, khách cần người trả lời, và danh sách link khi bài đã đăng (cả trên Slack). Áp dụng cho in-app, tiêu đề email và Slack.
  - Lý do đăng lỗi trong thông báo giờ dùng nguyên văn lời của nền tảng nếu có (ví dụ "Error validating access token: The session has been invalidated…"), không lặp lại câu chung chung.
  - Thông báo đã ghi trước khi deploy vẫn giữ chữ cũ.
  - Kiểm tra: typecheck, lint, 1957 unit test đạt (7 test mới). Đã in thử đoạn chữ thật của từng kênh cho trường hợp Instagram ở trên.

---

### 14/12

- **Đổi tên hiển thị thành "AHN Social Square" và bổ sung ở trang chính sách, điều khoản (yêu cầu gửi lại Meta App Review).** Reviewer yêu cầu: tên app và icon phải hiện trên website, favicon, và đầu trang Privacy Policy, Terms of Service; tiêu đề hai trang phải là "AHN Social Square Privacy Policy" và "AHN Social Square Terms of Service"; và hai văn bản phải nêu rõ "chúng tôi/chúng ta" là ai.
  - **Tên hiển thị:** mọi chuỗi người dùng thấy (tiêu đề trang, nội dung UI, email gửi đi, Slack, thông báo lỗi, trang review) đổi từ "AHN Social Square" thành "AHN Social Square". Tên gói `@orbit/*`, biến môi trường, cookie và khóa Redis giữ nguyên. Chú thích code và tài liệu trong `docs/` chưa đổi.
  - **Domain:** chuyển sang `ahnsocialsquare.site` (thay `socialsquare.site`) trong code, cấu hình MCP, tài liệu và các văn bản gửi reviewer. Anh cần đổi URL redirect ở từng portal (Meta, TikTok, Google, LinkedIn, Pinterest, X, Bluesky) và biến `APP_URL` trên Vercel/Railway.
  - **Trang chính sách và điều khoản:** tiêu đề trang và h1 đều có tên đầy đủ. Đầu trang có icon app (`brand/social-square-icon-512.png`, cùng nguồn với favicon). Phần mở đầu định nghĩa "AHN Social Square", "chúng tôi", "chúng ta" là AHN Group, đơn vị vận hành.
  - **Kiểm tra:** typecheck web đạt; 165 test notifications, validation và Bluesky đạt. Chưa xem trực quan trang chính sách và điều khoản trên trình duyệt.
  - **Việc của anh:** deploy, mở `/privacy-policy` và `/terms-of-service` để xem icon và tiêu đề, rồi nộp lại cho Meta và các nền tảng khác (đổi tên app ở các portal cũng cần làm).

### 16/12

- **X chỉ đăng bài, không đọc tự động (D-131).** X tính phí từng lượt đọc, nhưng worker vẫn tự đọc: sweep analytics đọc từng bài X mỗi 6 giờ (bài dưới 7 ngày) hoặc mỗi ngày, và sweep sức khỏe kết nối kiểm tra mỗi giờ.
  - Hai sweep đó bỏ qua X. Bài X lỗi không còn tự kiểm tra kết nối.
  - Vẫn đọc khi có người bấm: "Làm mới" analytics và "Kiểm tra ngay" kết nối.
  - Vẫn giữ việc đọc timeline X khi một lần đăng không rõ thành công hay chưa, để tránh đăng trùng.
  - **Đánh đổi:** số liệu X chỉ cập nhật khi có người bấm, và lỗi token X chỉ được phát hiện khi có bài đăng lỗi hoặc có người bấm kiểm tra.
  - **Kiểm tra:** build providers và worker đạt; 813 test unit của providers và worker đạt.
- **Chế độ X chỉ đăng chữ (`X_TEXT_ONLY`).** Ảnh và video là phần tốn nhiều lượt gọi X nhất, nên bật biến này thì bài X đi không kèm media. Mặc định tắt, vì bài sẽ đăng mà không có ảnh. Test: 844 test unit providers, config và worker đạt.
- **Link X viết dạng chữ (`X_PLAIN_LINKS`).** `https://host/path` đăng thành `host[.]tld/path`, để X không coi là link (bị tính $0.20). Người đọc không bấm được. Đối chiếu khi publish mơ hồ cũng bỏ qua dạng này, để không đăng trùng. Mặc định tắt. Test: 845 test unit đạt; chưa có test riêng cho đối chiếu với dạng chữ.

---

## Nền tảng mạng xã hội — ngày tích hợp

| Nền tảng | Ngày | Ghi chú |
|---|---|---|
| Facebook | 13/8 | Reels 18/8; bình luận 13/10 → 20/10; tin nhắn 23/10 |
| Instagram | 13–14/8 | Đăng nhập bằng username 14/8; bình luận 19/10; gia hạn token 19/10 (D-105) |
| TikTok | 17/8 | Đăng riêng tư khi chưa audit; trang reviewer 30/10 |
| Threads | 18/8 | |
| LinkedIn | 18–19/8 | |
| YouTube | 19/8 | Trang reviewer Google 30/10 |
| Pinterest | 19/8 | Chế độ sandbox 31/10 |
| X | 4/11 | Tính phí theo credit API |
| Bluesky | 5/11 | atproto OAuth |

## Hạ tầng — các lần thay đổi

| Ngày | Thay đổi |
|---|---|
| 13/8 | Vercel (web), Railway (worker), Redis Cloud, Supabase, S3 |
| 21/9 | Tạo lại database |
| 2/10 | Supabase và Redis Cloud cũ bị xóa → dựng lại; dùng pooler thay host IPv6 |
| 19/10, 27/10 | Redis đầy → xóa sạch, rồi viết script `redis-trim` |
| 21/10 | Railway hết trial → chuyển tài khoản Railway mới |
| 29/10 | Redis chuyển sang Railway |
| 9/11 | Còn 3 project Railway cùng deploy → nên giữ 1 |
| 11/11 | Domain mới `www.ahnsocialsquare.site` (thay `www.anhoi.co`) |
| 11/11 | Code sẵn sàng chuyển media từ AWS S3 sang Railway Bucket (D-118), chờ tạo bucket |

---

## Việc còn mở (tính đến 11/11)

0. **Hạ tầng (11/11):**
   - chuyển domain theo OWNER-TODO §0 — `APP_URL` đã đổi (11/11); còn phải đăng ký URL mới ở Firebase, Meta, TikTok (cả Sandbox), Google, LinkedIn, Pinterest, X và kết nối lại Bluesky;
   - chuyển media sang Railway Bucket theo OWNER-TODO §0b: tạo bucket → push → `cors`, `check` → `copy` → đổi biến → `copy` lần nữa.
1. **Xác nhận migration production.** Code D-116 đã push lúc 13:20 ngày 9/11. Nếu `pnpm db:migrate:deploy` chưa chạy thì Settings → Plan và `/admin/plans` sẽ báo lỗi. Lệnh này chạy cả D-113 (mở giới hạn gói) và D-116 (bảng yêu cầu nâng gói).
2. **Push** các commit timeline, D-117 và đổi domain.
3. **Meta App Review:**
   - quay lại video `instagram_business_basic` và `pages_read_user_content`, rồi nộp lại;
   - sửa các câu "PDF reports" và "xóa bình luận khi ngắt kết nối" trong những bản mô tả đã nộp.
4. Hồ sơ xác minh Google/YouTube và TikTok audit đang chờ.
5. Railway:
   - giữ một worker;
   - sửa Watch Paths, vì commit chỉ đổi `packages/` không làm worker redeploy;
   - bỏ `railway.json` trước 2026-12-01.
6. Đổi mật khẩu Redis Cloud cũ đã dán vào chat (19/10, 27/10), nếu instance đó còn chạy.
7. Các quyết định còn chờ trong kế hoạch AI trả lời bình luận (§11, D-115). Bảng giá và nội dung gói thật cho D-116.
8. D-117, còn chờ quyết định:
   - có đổi khóa ngoại `PostVariant → SocialAccount` sang `Restrict` không (cần migration);
   - có sửa việc luồng kết nối chuyển tài khoản đang hoạt động sang brand khác không.
9. Bật email và Slack (D-129, 26/11): verify `ahnmedia.com` trong Resend, đặt `RESEND_API_KEY` + `EMAIL_FROM` trên Railway và Vercel, rồi kết nối Slack ở Settings → Notifications. Sau đó chạy `pnpm test:integration` khi có Docker.
