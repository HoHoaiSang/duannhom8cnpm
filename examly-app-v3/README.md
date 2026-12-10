# Examly v3.0 – Hệ thống Quản lý Thi Trắc Nghiệm & Ngân Hàng Câu Hỏi

> **Điểm mới ở phiên bản v3.0:**
>
> - **Quản lý Môn học & Chương học toàn diện:** Bổ sung màn hình riêng cho Giảng viên (CRUD đầy đủ Môn học & Chương học, thống kê số chương/câu hỏi/lớp/đề thi theo từng môn, bảo vệ toàn vẹn dữ liệu khi xóa, đi nhanh sang Ngân hàng câu hỏi theo môn/chương).
> - **Dashboard tương tác (Giảng viên & Sinh viên):** Các thẻ KPI hỗ trợ click điều hướng trực tiếp tới phân hệ tương ứng; biểu đồ Dashboard Giảng viên (Câu hỏi theo môn & Tỷ lệ độ khó) hỗ trợ click lọc nhanh Ngân hàng câu hỏi.
> - **Thu gọn/mở rộng thanh điều hướng (Sidebar):** Hỗ trợ đóng mở sidebar mượt mà trên cả Desktop & Mobile, tự động ghi nhớ trạng thái trong `localStorage`.
> - **Đồng bộ bộ lọc câu hỏi:** Khắc phục và hỗ trợ đồng thời tham số `difficulty` và `difficulty_level` ở Backend.

Đồ án môn **Nhập môn Công nghệ Phần mềm – Nhóm 8 (PTIT)**  
Phiên bản **v2.0** được tái cấu trúc toàn diện với kiến trúc Backend MVC tách lớp (Routes → Controllers → Utils/Middleware), Frontend ES6 Modules (`api.js`, `store.js`, `ui.js`, `auth.js`, `lecturer.js`, `student.js`, `exam-room.js`, `main.js`), hỗ trợ đầy đủ **14 Biểu mẫu (BM01–BM14)** và **100% kịch bản kiểm thử** trong đặc tả đồ án.

---

## 1. Tính năng nổi bật phiên bản v2.0

### Xác thực & Hồ sơ (BM01 – BM05)

- Đăng nhập, đăng ký phân quyền **Giảng viên (`Lecturer`)** và **Sinh viên (`Student`)**, mật khẩu băm bằng **bcrypt** và JWT xác thực.
- Thanh đo độ mạnh mật khẩu theo thời gian thực.
- **Quên mật khẩu 3 bước qua OTP 6 số** (hiệu lực 5 phút, giới hạn nhập sai tối đa 5 lần, đếm ngược gửi lại 60s, hỗ trợ hiển thị OTP giả lập trên màn hình ở chế độ Demo).
- **Đăng nhập nhanh 1-Click Demo** ngay trên màn hình đăng nhập.
- Cập nhật hồ sơ cá nhân (BM04) và Đổi mật khẩu an toàn (BM05).

### Không gian Giảng viên (BM06 – BM11, BM14)

- **Quản lý Lớp học (BM06/BM07):** Tạo/Sửa lớp (tự sinh mã `EXM-XXXXX`, giữ nguyên mã lớp khi cập nhật), lọc theo học kỳ/môn học, sao chép mã lớp 1 chạm, xem chi tiết lớp (KPI sĩ số, tỷ lệ hoàn thành, quản lý danh sách sinh viên — xóa sinh viên khỏi lớp vẫn bảo toàn bảng điểm lịch sử).
- **Ngân hàng Câu hỏi (BM08/BM09):** Hỗ trợ cả **trắc nghiệm 1 đáp án (`single`)** và **nhiều đáp án đúng (`multiple`)** (2–6 phương án), thêm chương học mới trực tiếp trong form, tìm kiếm theo mã `#Q10xx` hoặc nội dung, tự động bảo vệ đáp án đúng của câu hỏi đã có sinh viên làm bài.
- **Quản lý Đề thi (BM10):**
  - Tạo đề **Thủ công** (lọc & chọn từng câu hỏi).
  - Sinh đề **Tự động theo ma trận độ khó** (hiển thị sẵn số câu khả dụng Dễ/Trung bình/Khó, có bước **Xem trước đề thi** và nút **Đổi câu khác** từng câu trước khi lưu).
- **Giao đề & Ca thi (BM11):** Cấu hình thời gian mở/đóng, thời lượng làm bài, công tắc **Trộn câu hỏi** và **Cho phép xem điểm/đáp án ngay sau khi nộp**, hỗ trợ đóng/mở/thu hồi ca thi.
- **Thống kê & Bảng điểm (BM14):**
  - KPI tổng quan có **so sánh chênh lệch điểm trung bình** so với ca thi trước trong cùng lớp.
  - Biểu đồ tương tác **Chart.js** chuyển đổi giữa **Phổ điểm 6 khoảng (0–2, 2–4, 4–6, 6–8, 8–9, 9–10)** và **Tỷ lệ Đạt / Không đạt**.
  - **Bảng điểm sinh viên** (lọc Đạt / Không đạt / Chưa thi, tìm kiếm, bấm xem chi tiết từng bài làm của sinh viên).
  - **Phân tích câu hỏi** sắp xếp từ câu khó nhất (tỷ lệ đúng thấp nhất) đến dễ nhất.
  - **Xuất Excel (.xlsx UTF-8)** chuẩn 2 sheet bằng `exceljs` và **In / Xuất PDF** (`@media print`).

### Không gian Sinh viên & Phòng thi trực tuyến (BM12 – BM13)

- Tham gia lớp bằng mã `EXM-XXXXX` (BM12).
- **Phòng thi trực tuyến toàn màn hình:**
  - Đồng bộ thời gian làm bài từ máy chủ (tải lại trang F5 không reset thời gian, không đổi thứ tự câu hỏi nhờ thuật toán `seededShuffle`).
  - **Lưu đáp án thời gian thực** & **Gắn cờ Xem lại câu hỏi** (`ATTEMPT_DETAIL.is_flagged`) đồng bộ trực tiếp vào CSDL.
  - Hỗ trợ phím tắt (`A–D` chọn đáp án, `← / →` chuyển câu, `F` gắn cờ).
  - Cảnh báo đếm ngược (vàng < 5 phút, đỏ < 1 phút) và **tự động thu bài (`Overdue`)** khi hết giờ.
- Chấm điểm tự động thang 10 ngay trên máy chủ (hỗ trợ khớp tập hợp đáp án cho câu nhiều lựa chọn), tôn trọng cấu hình ẩn/hiện điểm của giảng viên, xem chi tiết bài làm & lời giải thích (BM13).

---

## 2. Yêu cầu môi trường

- **Node.js** >= 18.x
- **MySQL** >= 8.0 (hoặc XAMPP / MariaDB tương thích)

---

## 3. Hướng dẫn cài đặt & khởi chạy nhanh

### Bước 1: Giải nén & cấu hình biến môi trường

```bash
cd examly-app-v3/backend
cp .env.example .env
```

Mở tệp `backend/.env` và cập nhật `DB_USER`, `DB_PASSWORD`, `DB_PORT` khớp với máy chủ MySQL trên máy bạn.

### Bước 2: Cài đặt thư viện Node.js

```bash
npm install
```

### Bước 3: Khởi tạo CSDL `examly_db` và nạp dữ liệu mẫu PTIT

```bash
npm run init-db
```

Lệnh này tự động tạo database `examly_db`, tạo toàn bộ 12 bảng chuẩn (`schema.sql`) và nạp đầy đủ dữ liệu mẫu (`seed.sql`): 4 môn học, 12 chương, 48 câu hỏi, 4 lớp học, 10 sinh viên PTIT, 5 đề thi, 6 ca thi (gồm cả 2 ca thi đang mở sẵn cho sinh viên vào làm bài ngay) và lịch sử điểm thi phong phú.

### Bước 4: Khởi chạy máy chủ

```bash
npm start
```

Truy cập trình duyệt tại: **http://localhost:3000**

---

## 4. Tài khoản Demo mặc định (Mật khẩu: `Examly@123`)

| Vai trò         | Họ và tên                   | Email                            | Mã số        |
| :-------------- | :-------------------------- | :------------------------------- | :----------- |
| **Giảng viên**  | ThS. Nguyễn Thị Bích Nguyên | `gv.nguyen@ptit.edu.vn`          | `GVPTIT01`   |
| **Sinh viên 1** | Phạm Thị Hà Minh            | `n24dcpt029@student.ptit.edu.vn` | `N24DCPT029` |
| **Sinh viên 2** | Hồ Hoài Sang                | `n24dccn159@student.ptit.edu.vn` | `N24DCCN159` |
| **Sinh viên 3** | Lê Quốc Thắng               | `n24dccn162@student.ptit.edu.vn` | `N24DCCN162` |

> Bạn có thể bấm các nút **Đăng nhập nhanh Demo (1-Click)** trực tiếp trên màn hình đăng nhập mà không cần gõ mật khẩu!
