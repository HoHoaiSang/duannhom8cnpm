

CREATE DATABASE IF NOT EXISTS examly_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE examly_db;

SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS RESULT;
DROP TABLE IF EXISTS ATTEMPT_DETAIL;
DROP TABLE IF EXISTS EXAM_ATTEMPT;
DROP TABLE IF EXISTS EXAM_ASSIGNMENT;
DROP TABLE IF EXISTS EXAM_DETAIL;
DROP TABLE IF EXISTS EXAM;
DROP TABLE IF EXISTS ENROLLMENT;
DROP TABLE IF EXISTS CLASS;
DROP TABLE IF EXISTS ANSWER;
DROP TABLE IF EXISTS QUESTION;
DROP TABLE IF EXISTS CHAPTER;
DROP TABLE IF EXISTS SUBJECT;
DROP TABLE IF EXISTS USER;

SET FOREIGN_KEY_CHECKS = 1;

-- 1. Bảng USER (Tài khoản người dùng: Giảng viên / Sinh viên + OTP khôi phục mật khẩu)
CREATE TABLE USER (
    user_id INT AUTO_INCREMENT PRIMARY KEY,
    username VARCHAR(100) NOT NULL UNIQUE COMMENT 'Tên đăng nhập tự sinh từ email',
    full_name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    student_code VARCHAR(30) UNIQUE DEFAULT NULL COMMENT 'MSSV hoặc Mã GV hiển thị ở danh sách lớp & bảng điểm',
    phone VARCHAR(20) DEFAULT NULL COMMENT 'Số điện thoại liên hệ (BM05)',
    password VARCHAR(255) NOT NULL COMMENT 'Mật khẩu mã hóa bcrypt',
    role ENUM('Lecturer', 'Student') NOT NULL DEFAULT 'Student',
    otp_code VARCHAR(10) DEFAULT NULL COMMENT 'Mã OTP 6 số khôi phục mật khẩu (BM03)',
    otp_expires_at DATETIME DEFAULT NULL COMMENT 'Thời điểm hết hạn mã OTP (5 phút)',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_user_role (role),
    INDEX idx_user_student_code (student_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Bảng SUBJECT (Danh mục môn học)
CREATE TABLE SUBJECT (
    subject_id INT AUTO_INCREMENT PRIMARY KEY,
    subject_code VARCHAR(30) UNIQUE DEFAULT NULL COMMENT 'Mã học phần PTIT (VD: INT1340)',
    subject_name VARCHAR(150) NOT NULL UNIQUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Bảng CHAPTER (Chương / Bài học thuộc môn học)
CREATE TABLE CHAPTER (
    chapter_id INT AUTO_INCREMENT PRIMARY KEY,
    chapter_name VARCHAR(150) NOT NULL,
    chapter_order INT NOT NULL DEFAULT 1,
    subject_id INT NOT NULL,
    CONSTRAINT fk_chapter_subject FOREIGN KEY (subject_id)
        REFERENCES SUBJECT(subject_id) ON DELETE CASCADE ON UPDATE CASCADE,
    UNIQUE KEY uq_chapter_subject (subject_id, chapter_name),
    INDEX idx_chapter_subject_order (subject_id, chapter_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Bảng QUESTION (Ngân hàng câu hỏi trắc nghiệm)
CREATE TABLE QUESTION (
    question_id INT AUTO_INCREMENT PRIMARY KEY,
    content TEXT NOT NULL,
    difficulty_level ENUM('Easy', 'Medium', 'Hard') NOT NULL DEFAULT 'Easy',
    question_type ENUM('single', 'multiple') NOT NULL DEFAULT 'single' COMMENT 'Tự động xác định theo số đáp án đúng',
    explanation TEXT DEFAULT NULL COMMENT 'Lời giải thích đáp án (BM08)',
    chapter_id INT NOT NULL,
    lecturer_id INT NOT NULL COMMENT 'Giảng viên quản lý câu hỏi',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_question_chapter FOREIGN KEY (chapter_id)
        REFERENCES CHAPTER(chapter_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_question_lecturer FOREIGN KEY (lecturer_id)
        REFERENCES USER(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    INDEX idx_question_filter (lecturer_id, chapter_id, difficulty_level),
    INDEX idx_question_chapter_diff (chapter_id, difficulty_level)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Bảng ANSWER (Các phương án lựa chọn của câu hỏi)
CREATE TABLE ANSWER (
    answer_id INT AUTO_INCREMENT PRIMARY KEY,
    content TEXT NOT NULL,
    is_correct BOOLEAN NOT NULL DEFAULT FALSE,
    answer_order INT NOT NULL DEFAULT 1,
    question_id INT NOT NULL,
    CONSTRAINT fk_answer_question FOREIGN KEY (question_id)
        REFERENCES QUESTION(question_id) ON DELETE CASCADE ON UPDATE CASCADE,
    INDEX idx_answer_question (question_id, answer_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Bảng CLASS (Lớp học phần)
CREATE TABLE CLASS (
    class_id INT AUTO_INCREMENT PRIMARY KEY,
    class_name VARCHAR(150) NOT NULL,
    join_code VARCHAR(20) NOT NULL UNIQUE COMMENT 'Mã tự sinh định dạng EXM-XXXXX',
    semester VARCHAR(50) NOT NULL,
    major VARCHAR(100) DEFAULT NULL COMMENT 'Ngành học (BM11, BM14)',
    schedule VARCHAR(100) DEFAULT NULL COMMENT 'Lịch học (VD: Thứ 2 - Ca 1)',
    max_students INT DEFAULT NULL,
    description TEXT DEFAULT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    subject_id INT NOT NULL,
    lecturer_id INT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_class_subject FOREIGN KEY (subject_id)
        REFERENCES SUBJECT(subject_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_class_lecturer FOREIGN KEY (lecturer_id)
        REFERENCES USER(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    INDEX idx_class_lecturer_semester (lecturer_id, semester),
    INDEX idx_class_join_code (join_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Bảng ENROLLMENT (Danh sách sinh viên tham gia lớp)
CREATE TABLE ENROLLMENT (
    class_id INT NOT NULL,
    user_id INT NOT NULL,
    join_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (class_id, user_id),
    CONSTRAINT fk_enrollment_class FOREIGN KEY (class_id)
        REFERENCES CLASS(class_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_enrollment_user FOREIGN KEY (user_id)
        REFERENCES USER(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    INDEX idx_enrollment_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Bảng EXAM (Thông tin đề thi)
CREATE TABLE EXAM (
    exam_id INT AUTO_INCREMENT PRIMARY KEY,
    exam_code VARCHAR(30) UNIQUE DEFAULT NULL COMMENT 'Mã đề thi hiển thị ở BM11 (VD: EXM-DE001)',
    exam_name VARCHAR(150) NOT NULL,
    duration_minutes INT NOT NULL DEFAULT 45,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    subject_id INT NOT NULL,
    lecturer_id INT NOT NULL,
    CONSTRAINT fk_exam_subject FOREIGN KEY (subject_id)
        REFERENCES SUBJECT(subject_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_exam_lecturer FOREIGN KEY (lecturer_id)
        REFERENCES USER(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    INDEX idx_exam_lecturer_subject (lecturer_id, subject_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Bảng EXAM_DETAIL (Danh sách câu hỏi thuộc đề thi)
CREATE TABLE EXAM_DETAIL (
    exam_id INT NOT NULL,
    question_id INT NOT NULL,
    question_order INT NOT NULL,
    points DECIMAL(4,2) NOT NULL DEFAULT 1.00,
    PRIMARY KEY (exam_id, question_id),
    CONSTRAINT fk_examdetail_exam FOREIGN KEY (exam_id)
        REFERENCES EXAM(exam_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_examdetail_question FOREIGN KEY (question_id)
        REFERENCES QUESTION(question_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    INDEX idx_examdetail_question (question_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10. Bảng EXAM_ASSIGNMENT (Phân công đề thi cho lớp học phần - BM11)
CREATE TABLE EXAM_ASSIGNMENT (
    assignment_id INT AUTO_INCREMENT PRIMARY KEY,
    exam_id INT NOT NULL,
    class_id INT NOT NULL,
    start_time DATETIME NOT NULL,
    end_time DATETIME NOT NULL,
    duration_minutes INT NOT NULL COMMENT 'Thời lượng làm bài cho ca thi (phút)',
    shuffle_questions BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Tùy chọn BM11: Xáo trộn thứ tự câu hỏi',
    show_result_immediately BOOLEAN NOT NULL DEFAULT TRUE COMMENT 'Tùy chọn BM11: Cho phép xem kết quả & đáp án ngay',
    status ENUM('OPEN', 'CLOSED', 'CANCELLED') NOT NULL DEFAULT 'OPEN',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_exam_class (exam_id, class_id),
    CONSTRAINT fk_assignment_exam FOREIGN KEY (exam_id)
        REFERENCES EXAM(exam_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_assignment_class FOREIGN KEY (class_id)
        REFERENCES CLASS(class_id) ON DELETE CASCADE ON UPDATE CASCADE,
    INDEX idx_assignment_class_time (class_id, start_time, end_time),
    INDEX idx_assignment_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 11. Bảng EXAM_ATTEMPT (Lượt làm bài của sinh viên)
CREATE TABLE EXAM_ATTEMPT (
    attempt_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    exam_id INT NOT NULL,
    assignment_id INT NOT NULL,
    class_id INT NOT NULL,
    start_time DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    end_time DATETIME DEFAULT NULL,
    status ENUM('In Progress', 'Submitted', 'Overdue') NOT NULL DEFAULT 'In Progress',
    UNIQUE KEY uq_student_assignment (user_id, assignment_id),
    CONSTRAINT fk_attempt_user FOREIGN KEY (user_id)
        REFERENCES USER(user_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_attempt_exam FOREIGN KEY (exam_id)
        REFERENCES EXAM(exam_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_attempt_assignment FOREIGN KEY (assignment_id)
        REFERENCES EXAM_ASSIGNMENT(assignment_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_attempt_class FOREIGN KEY (class_id)
        REFERENCES CLASS(class_id) ON DELETE CASCADE ON UPDATE CASCADE,
    INDEX idx_attempt_assignment_status (assignment_id, status),
    INDEX idx_attempt_user_class (user_id, class_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 12. Bảng ATTEMPT_DETAIL (Đáp án SV chọn & trạng thái gắn cờ Xem lại câu hỏi theo thời gian thực)
CREATE TABLE ATTEMPT_DETAIL (
    attempt_id INT NOT NULL,
    question_id INT NOT NULL,
    selected_answer_id INT DEFAULT NULL COMMENT 'Đáp án chính (FK tương thích ERD bảng 3.12)',
    selected_answer_ids JSON DEFAULT NULL COMMENT 'Mảng answer_id đã chọn (hỗ trợ cả single & multiple choice)',
    is_flagged BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Trạng thái nút Xem lại câu hỏi lưu thời gian thực',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (attempt_id, question_id),
    CONSTRAINT fk_attemptdetail_attempt FOREIGN KEY (attempt_id)
        REFERENCES EXAM_ATTEMPT(attempt_id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_attemptdetail_question FOREIGN KEY (question_id)
        REFERENCES QUESTION(question_id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_attemptdetail_answer FOREIGN KEY (selected_answer_id)
        REFERENCES ANSWER(answer_id) ON DELETE SET NULL ON UPDATE CASCADE,
    INDEX idx_attemptdetail_flagged (attempt_id, is_flagged)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 13. Bảng RESULT (Bảng điểm tổng kết sau khi tự động chấm)
CREATE TABLE RESULT (
    result_id INT AUTO_INCREMENT PRIMARY KEY,
    attempt_id INT NOT NULL UNIQUE,
    total_score DECIMAL(4,2) NOT NULL COMMENT 'Điểm thang 10 làm tròn 2 chữ số thập phân',
    correct_count INT NOT NULL DEFAULT 0,
    incorrect_count INT NOT NULL DEFAULT 0,
    unanswered_count INT NOT NULL DEFAULT 0,
    total_questions INT NOT NULL DEFAULT 0,
    graded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_result_attempt FOREIGN KEY (attempt_id)
        REFERENCES EXAM_ATTEMPT(attempt_id) ON DELETE CASCADE ON UPDATE CASCADE,
    INDEX idx_result_score (total_score)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
