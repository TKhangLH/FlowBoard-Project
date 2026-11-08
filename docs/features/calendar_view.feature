Feature: Giao diện Calendar View và quản lý hạn chót
  Để xem và quản lý thẻ công việc theo lịch
  Với tư cách là người dùng
  Tôi muốn có một giao diện dạng lịch để hiển thị các thẻ theo hạn chót

  Scenario: Hiển thị các thẻ có hạn chót trên Calendar View
    Given Người dùng đang xem bảng "Dự án FlowBoard"
    And Có các thẻ với hạn chót:
      | Thẻ            | Hạn chót          |
      | Thẻ A          | 2026-11-15        |
      | Thẻ B          | 2026-11-20        |
    When Người dùng chọn tùy chọn "Calendar View"
    Then Giao diện chuyển sang chế độ lịch (FullCalendar)
    And Thẻ "Thẻ A" hiển thị trên ngày 15/11/2026
    And Thẻ "Thẻ B" hiển thị trên ngày 20/11/2026

  Scenario: Kéo thẻ trên Calendar để đổi hạn chót
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Calendar View"
    And Thẻ "Thẻ A" đang hiển thị trên ngày 2026-11-15
    When Người dùng kéo thẻ "Thẻ A" từ ngày 2026-11-15
    And Thả thẻ đó vào ngày 2026-11-18 trên lịch
    Then Hạn chót của thẻ "Thẻ A" được cập nhật thành 2026-11-18
    And Thẻ "Thẻ A" hiển thị trên ngày 2026-11-18 trong Calendar View

  Scenario: Kéo thẻ không có hạn chót vào lịch để đặt hạn chót
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Calendar View"
    And Có một khu vực "Chưa lên lịch" chứa thẻ "Thẻ không hạn chót"
    When Người dùng kéo thẻ "Thẻ không hạn chót" từ khu vực "Chưa lên lịch"
    And Thả thẻ đó vào ngày 2026-11-25 trên lịch
    Then Hạn chót của thẻ "Thẻ không hạn chót" được đặt thành 2026-11-25
    And Thẻ "Thẻ không hạn chót" hiển thị trên ngày 2026-11-25 trong Calendar View
    And Thẻ "Thẻ không hạn chót" không còn trong khu vực "Chưa lên lịch"

  Scenario: Khu vực "Chưa lên lịch" hiển thị các thẻ không có hạn chót
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Calendar View"
    And Có thẻ "Thẻ C" không có hạn chót
    And Có thẻ "Thẻ D" có hạn chót là 2026-12-01
    When Người dùng xem Calendar View
    Then Khu vực "Chưa lên lịch" hiển thị thẻ "Thẻ C"
    And Thẻ "Thẻ D" không hiển thị trong khu vực "Chưa lên lịch"

  Scenario: Xóa hạn chót bằng cách kéo thẻ ra khỏi lịch vào khu vực "Chưa lên lịch"
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Calendar View"
    And Thẻ "Thẻ A" đang hiển thị trên ngày 2026-11-15
    When Người dùng kéo thẻ "Thẻ A" từ ngày 2026-11-15
    And Thả thẻ đó vào khu vực "Chưa lên lịch"
    Then Hạn chót của thẻ "Thẻ A" bị xóa
    And Thẻ "Thẻ A" hiển thị trong khu vực "Chưa lên lịch"
    And Thẻ "Thẻ A" không còn hiển thị trên lịch

  # --- Tình huống biên ---
  Scenario: Calendar View khi không có thẻ nào
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Calendar View"
    And Board "Dự án FlowBoard" không có bất kỳ thẻ nào có hạn chót hoặc không có hạn chót
    When Người dùng truy cập Calendar View
    Then Lịch hiển thị trống rỗng (không có thẻ nào trên các ngày)
    And Khu vực "Chưa lên lịch" cũng trống rỗng (hoặc hiển thị thông báo "Không có thẻ chưa lên lịch")

  Scenario: Kéo thẻ vào một ngày đã có rất nhiều thẻ
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Calendar View"
    And Ngày 2026-11-20 đã có 10 thẻ khác hiển thị
    And Thẻ "Thẻ mới" không có hạn chót và nằm trong khu vực "Chưa lên lịch"
    When Người dùng kéo thẻ "Thẻ mới" vào ngày 2026-11-20
    Then Thẻ "Thẻ mới" được thêm vào ngày 2026-11-20
    And Giao diện xử lý việc hiển thị nhiều thẻ trên một ngày (ví dụ: hiển thị số lượng thẻ, cuộn, popover)

  Scenario: Xử lý lỗi hệ thống khi kéo thả thẻ trên Calendar
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Calendar View"
    And Hệ thống gặp lỗi khi cập nhật hạn chót qua API (ví dụ: lỗi 500)
    And Thẻ "Thẻ bị lỗi" đang hiển thị trên ngày 2026-11-10
    When Người dùng kéo thẻ "Thẻ bị lỗi" từ ngày 2026-11-10 sang ngày 2026-11-12
    Then Hệ thống hiển thị thông báo lỗi "Đã xảy ra lỗi khi cập nhật hạn chót. Vui lòng thử lại sau."
    And Vị trí của thẻ "Thẻ bị lỗi" trên lịch trở về ngày 2026-11-10 (rollback)