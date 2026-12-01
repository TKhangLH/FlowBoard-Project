# Đề xuất gom nhóm theo hạn chót. Bản hiện tại hỗ trợ lọc theo hạn chót và gom nhóm theo danh sách.
@planned
Feature: Gom nhóm thẻ theo Hạn chót
  Để theo dõi tiến độ công việc theo thời gian
  Với tư cách là người quản lý hoặc thành viên nhóm
  Tôi muốn có thể gom nhóm các thẻ theo hạn chót

  Scenario: Hiển thị các thẻ được gom nhóm theo trạng thái Hạn chót (Quá hạn, Hôm nay, Tuần này, Tương lai, Không có hạn chót)
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Các thẻ có hạn chót:
      | Thẻ         | Hạn chót               |
      | Thẻ Quá hạn | Ngày hôm qua           |
      | Thẻ Hôm nay | Ngày hôm nay           |
      | Thẻ Tuần này| Ngày mai trong tuần này |
      | Thẻ Tương lai| Tuần sau              |
      | Thẻ Không HC| Không có               |
    When Người dùng chọn tùy chọn "Gom nhóm theo Hạn chót"
    Then Các thẻ được hiển thị gom nhóm dưới các tiêu đề thời gian:
      | Nhóm Hạn chót      | Thẻ           |
      | Quá hạn            | Thẻ Quá hạn   |
      | Hôm nay            | Thẻ Hôm nay   |
      | Tuần này           | Thẻ Tuần này  |
      | Tương lai          | Thẻ Tương lai |
      | Không có hạn chót  | Thẻ Không HC  |

  Scenario: Cập nhật hạn chót của thẻ ảnh hưởng đến nhóm
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View" được gom nhóm theo Hạn chót
    And Thẻ "Thẻ Hôm nay" đang nằm trong nhóm "Hôm nay"
    When Người dùng thay đổi hạn chót của thẻ "Thẻ Hôm nay" thành "Tuần sau"
    Then Thẻ "Thẻ Hôm nay" di chuyển từ nhóm "Hôm nay" sang nhóm "Tương lai"

  # --- Tình huống biên ---
  Scenario: Gom nhóm khi tất cả các thẻ không có hạn chót
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Tất cả các thẻ trên Board đều không có hạn chót
    When Người dùng chọn tùy chọn "Gom nhóm theo Hạn chót"
    Then Tất cả các thẻ đều hiển thị trong nhóm "Không có hạn chót"
    And Không có nhóm hạn chót cụ thể nào (Quá hạn, Hôm nay, Tuần này, Tương lai) xuất hiện

  Scenario: Gom nhóm khi tất cả các thẻ đều quá hạn
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Tất cả các thẻ trên Board đều có hạn chót là "Ngày hôm qua"
    When Người dùng chọn tùy chọn "Gom nhóm theo Hạn chót"
    Then Tất cả các thẻ đều hiển thị trong nhóm "Quá hạn"
    And Không có nhóm hạn chót nào khác xuất hiện

  Scenario: Gom nhóm thẻ với hạn chót rất xa trong tương lai
    Given Người dùng đang xem bảng "Dự án FlowBoard" ở chế độ "Table View"
    And Có thẻ "Thẻ Tương lai xa" với hạn chót là "2030-01-01"
    When Người dùng chọn tùy chọn "Gom nhóm theo Hạn chót"
    Then Thẻ "Thẻ Tương lai xa" hiển thị trong nhóm "Tương lai"