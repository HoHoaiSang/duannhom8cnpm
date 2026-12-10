# Examly – Ứng dụng Quản lý Thi Trắc Nghiệm & Ngân Hàng Câu Hỏi (PTIT)

hướng dẫn cài đặt và chạy dự án dành cho máy tính Windows chưa cài đặt Node.js và MySQL.

## 1. Tải và cài đặt phần mềm môi trường

Hãy tải và cài đặt lần lượt 2 công cụ bắt buộc dưới đây trước khi chạy mã nguồn:

1. **Node.js (v26.14.0 LTS):**
   - Link tải trực tiếp: https://nodejs.org/dist/v26.14.0/node-v26.14.0-x64.msi
   - **Cách cài đặt:** Mở file `.msi` vừa tải về bấm **Next** tích chọn _I accept the terms..._ bấm **Next** liên tục giữ nguyên các thiết lập mặc định (không cần tích vào ô cài _Tools for Native Modules_ để cài cho nhanh) bấm **Install** **Finish**.

2. **MySQL Server & Workbench (v8.0.46):**
   - Link tải trực tiếp: https://dev.mysql.com/get/Downloads/MySQLInstaller/mysql-installer-community-8.0.46.0.msi
   - **Cách cài đặt:**
     - Mở file `.msi` vừa tải ở màn hình _Choosing a Setup Type_, chọn **Developer Default** (hoặc **Full**) bấm **Next** **Execute** **Next**.
     - Đến bước **Accounts and Roles** (quan trọng): Nhập mật khẩu cho tài khoản quản trị `root` tại ô **MySQL Root Password** và **Repeat Password** (ví dụ đặt là `123456` hoặc `root` cho dễ nhớ) **HÃY GHI NHỚ MẬT KHẨU NÀY** để điền vào file cấu hình ở Bước 3.
     - Tiếp tục bấm **Next** **Execute** **Finish** cho đến khi hoàn tất trình cài đặt.

---

## 2. Giải nén mã nguồn và cài đặt thư viện

1. Giải nén thư mục dự án **`examly-app-v3`** ra một ổ đĩa dễ tìm (ví dụ: `D:\).
2. Mở **Windows PowerShell** (bấm phím `Windows`, gõ `PowerShell` và nhấn `Enter`).
3. Di chuyển vào thư mục `backend` của dự án bằng lệnh:

   cd D:\examly-app-v3\backend

   _(Nếu bạn để thư mục ở ổ `C:` hoặc Desktop thì sửa lại đường dẫn tương ứng)_.

4. Chạy lệnh tải các thư viện cần thiết cho Backend:

   npm install

   _(Chờ khoảng 15–30 giây cho đến khi terminal chạy xong và hiện lại dòng nhắc `PS ...>` mà không có lỗi đỏ)_.

---

## 3. Cấu hình mật khẩu MySQL trong tệp `.env`

1. Mở thư mục `examly-app-v3\backend\` trên máy tính.

2. Mở tệp `.env` bằng Notepad hoặc VS Code, sẽ hiện ra nội dung sau vào và hãy **thay mật khẩu MySQL bạn đã đặt ở Bước 1.2 vào dòng `DB_PASSWORD=`**:

PORT=3000
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=**dien_mat_khau_mysql_cua_ban_vao_day**
.....

> **Ví dụ:** Nếu lúc cài MySQL bạn đặt mật khẩu `root` là `123456`, thì dòng thứ 5 phải sửa thành:
> `DB_PASSWORD=123456`
> _(Lưu ý: Không có dấu cách thừa sau dấu `=`, sau đó bấm `Ctrl + S` để lưu tệp lại)_.

---

## 4. Khởi tạo Cơ sở dữ liệu & Chạy ứng dụng

Quay lại cửa sổ **Windows PowerShell** đang đứng ở thư mục `examly-app-v3\backend` và chạy lần lượt 2 lệnh sau:

npm run init-db

- **Thành công khi thấy thông báo:**
  `✅ Khởi tạo CSDL examly_db hoàn tất!`
- _(Nếu gặp lỗi `ER_ACCESS_DENIED_ERROR`, hãy mở lại tệp `.env` kiểm tra xem `DB_PASSWORD` đã khớp với mật khẩu MySQL vừa cài chưa)_.

npm start

- **Thành công khi thấy thông báo:** Server đang chạy tại cổng `3000` (giữ nguyên cửa sổ PowerShell này trong suốt quá trình sử dụng web; nếu tắt cửa sổ này thì web sẽ ngừng chạy).

---

## 5. Truy cập giao diện & Tài khoản mẫu để kiểm thử

Mở trình duyệt và truy cập địa chỉ:
👉 http://localhost:3000

### Danh sách tài khoản mẫu có sẵn

**Mật khẩu chung cho tất cả tài khoản:** `Examly@123`

| Vai trò         | Email đăng nhập                  | Mã SV / GV   | Dữ liệu mẫu đi kèm                                                                                                 |
| :-------------- | :------------------------------- | :----------- | :----------------------------------------------------------------------------------------------------------------- |
| **Giảng viên**  | `gv.nguyen@ptit.edu.vn`          | `GV-CNPM01`  | Có sẵn 3 lớp học (`EXM-CNPM1`, `EXM-CNPM2`, `EXM-WEB01`), 12 câu hỏi, 2 đề thi, 3 ca thi và thống kê điểm.         |
| **Sinh viên 1** | `n24dcpt029@student.ptit.edu.vn` | `N24DCPT029` | Đã tham gia lớp `EXM-CNPM1` & `EXM-WEB01`, có sẵn bài thi đang mở để test làm bài, auto-save khi F5 và nộp bài.    |
| **Sinh viên 2** | `n24dccn159@student.ptit.edu.vn` | `N24DCCN159` | Đã tham gia lớp `EXM-CNPM1` & `EXM-CNPM2`, có sẵn bài thi để test xáo trộn câu hỏi và chấm điểm nhiều đáp án đúng. |

### Lưu ý khi test tính năng Đăng ký mới / Quên mật khẩu (OTP)

- Hệ thống đã bật sẵn chế độ `DEMO_SHOW_OTP=true` trong `.env`. Khi đăng ký tài khoản mới hoặc khôi phục mật khẩu, mã **OTP 6 số** (hiệu lực 5 phút) sẽ hiển thị trực tiếp trên khung thông báo màu vàng ngay trên màn hình web (và in trong cửa sổ PowerShell) để kiểm thử ngay mà không cần cấu hình email thật.

---

## 6. Một số lỗi thường gặp khi mới cài đặt

- **Lỗi `'npm' is not recognized...`:** Do vừa cài Node.js xong nhưng chưa tắt cửa sổ PowerShell cũ. Hãy tắt toàn bộ PowerShell / VS Code rồi mở lại cửa sổ mới.
- **Lỗi `Error: listen EADDRINUSE: address already in use :::3000`:** Do bạn đã bật `npm start` ở một cửa sổ khác từ trước nên cổng `3000` đang bận. Hãy tắt cửa sổ cũ đó đi rồi chạy lại.
