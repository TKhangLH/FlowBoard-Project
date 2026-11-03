# language: vi
# API request/response contract and implementation status: ../api-contract.md
Feature: [PBI-012] API Kéo-thả và Di chuyển Thẻ (Card Move API)
  Để hỗ trợ tính năng kéo-thả (Drag & Drop) thẻ trên bảng Kanban
  Với tư cách là thành viên (Admin hoặc Member) của Board
  Tôi muốn gọi API để di chuyển thẻ sang cột khác hoặc thay đổi thứ tự trong cùng một cột

  Background:
    Given Hệ thống đã áp dụng chuẩn Fractional Indexing Base62 (khởi tạo 'a0', bước nhảy 'a1', 'a2', chèn giữa 'a0V')
    And Một Board có tên "Dự án FlowBoard" tồn tại
    And Cột "Cần làm" (List A) và cột "Đang thực hiện" (List B) thuộc cùng Board "Dự án FlowBoard"
    And "Admin User" có vai trò "Admin" trong Board
    And "Member User" có vai trò "Member" trong Board
    And "Observer User" có vai trò "Observer" trong Board
    And Cột "Cần làm" đang có thẻ "Thiết kế UI" với position "a0" và thẻ "Viết API" với position "a1"

  # ===================================================================
  # I. KỊCH BẢN THÀNH CÔNG (HAPPY PATHS)
  # ===================================================================
  Scenario: Di chuyển thẻ sang cột khác (List A -> List B) thành công
    Given "Member User" đã đăng nhập
    When "Member User" gửi yêu cầu PATCH "/api/cards/:id/move" cho thẻ "Thiết kế UI" với payload:
      """
      {
        "targetListId": "<id-cột-Đang-thực-hiện>",
        "position": "a0"
      }
      """
    Then API trả về mã trạng thái HTTP 200
    And Thẻ "Thiết kế UI" thuộc về cột "Đang thực hiện" với position "a0"
    And Thẻ "Thiết kế UI" không còn thuộc cột "Cần làm"
    And Trường "updatedAt" của thẻ được cập nhật thời gian mới

  Scenario: Đổi vị trí thẻ trong cùng một cột (Reorder in same List) bằng Fractional Indexing
    Given "Member User" đã đăng nhập
    And Cột "Cần làm" có thẻ "Thiết kế UI" (pos: "a0") và "Viết API" (pos: "a1")
    When "Member User" kéo thẻ "Viết API" lên trên thẻ "Thiết kế UI" và gửi PATCH "/api/cards/:id/move" với payload:
      """
      {
        "targetListId": "<id-cột-Cần-làm>",
        "nextKey": "a0"
      }
      """
    Then API tính toán position mới bằng Fractional Indexing
    And API trả về mã trạng thái HTTP 200 kèm position mới nhỏ hơn "a0" (hoặc position hợp lệ đã cấp)
    And Thứ tự hiển thị mới trong cột "Cần làm" là "Viết API" đứng trước "Thiết kế UI"

  Scenario: Chèn thẻ vào giữa hai thẻ khác trong cùng cột
    Given "Admin User" đã đăng nhập
    And Cột "Cần làm" có 2 thẻ: thẻ 1 (pos: "a0") và thẻ 2 (pos: "a1")
    When "Admin User" di chuyển một thẻ vào giữa 2 thẻ này với payload:
      """
      {
        "targetListId": "<id-cột-Cần-làm>",
        "prevKey": "a0",
        "nextKey": "a1"
      }
      """
    Then API trả về mã trạng thái HTTP 200
    And Thẻ được cấp position mới là "a0V" (nằm chính xác giữa "a0" và "a1")

  # ===================================================================
  # II. KIỂM SOÁT PHÂN QUYỀN RBAC (GUARD PBI-009)
  # ===================================================================
  Scenario: Chặn Observer cố gắng kéo-thả di chuyển thẻ
    Given "Observer User" đã đăng nhập
    When "Observer User" gửi yêu cầu PATCH "/api/cards/:id/move" để di chuyển thẻ "Thiết kế UI"
    Then API trả về mã trạng thái HTTP 403 Forbidden
    And Thông báo lỗi là "Không đủ quyền thực hiện thao tác."
    And Vị trí và cột của thẻ "Thiết kế UI" trong Database không bị thay đổi

  Scenario: Chặn người dùng chưa đăng nhập di chuyển thẻ
    Given Người dùng chưa đăng nhập (không có Bearer Token)
    When Người dùng gửi yêu cầu PATCH "/api/cards/:id/move"
    Then API trả về mã trạng thái HTTP 401 Unauthorized
    And Thông báo lỗi là "Phiên đăng nhập không hợp lệ hoặc đã hết hạn."

  Scenario: Chặn người dùng không phải thành viên của Board
    Given Một người dùng "Guest User" không thuộc Board "Dự án FlowBoard" đã đăng nhập
    When "Guest User" gửi yêu cầu PATCH "/api/cards/:id/move" cho thẻ "Thiết kế UI"
    Then API trả về mã trạng thái HTTP 403 Forbidden
    And Thông báo lỗi là "Không đủ quyền thực hiện thao tác."

  # ===================================================================
  # III. TÍNH TOÀN VẸN DỮ LIỆU & RÀNG BUỘC KIẾN TRÚC (EDGE CASES)
  # ===================================================================
  Scenario: Chặn di chuyển thẻ sang một cột thuộc Board khác (Cross-board Move)
    Given "Member User" đã đăng nhập
    And Một Board khác có tên "Board Ngoài" chứa cột "Cột Lạ"
    When "Member User" gửi yêu cầu PATCH "/api/cards/:id/move" cho thẻ "Thiết kế UI" với targetListId là "Cột Lạ"
    Then API trả về mã trạng thái HTTP 400 Bad Request
    And Thông báo lỗi là "Không thể di chuyển thẻ sang bảng khác."
    And Thẻ "Thiết kế UI" vẫn giữ nguyên ở cột "Cần làm"

  Scenario: Thất bại khi thẻ nguồn không tồn tại
    Given "Member User" đã đăng nhập
    When "Member User" gửi yêu cầu PATCH "/api/cards/:id/move" với ID thẻ không tồn tại trong hệ thống
    Then API trả về mã trạng thái HTTP 404 Not Found
    And Thông báo lỗi là "Không tìm thấy thẻ."

  Scenario: Thất bại khi cột đích không tồn tại
    Given "Member User" đã đăng nhập
    When "Member User" gửi yêu cầu PATCH "/api/cards/:id/move" cho thẻ "Thiết kế UI" với targetListId không tồn tại
    Then API trả về mã trạng thái HTTP 404 Not Found
    And Thông báo lỗi là "Không tìm thấy danh sách đích."

  Scenario: Thất bại khi payload thiếu thông tin cột đích (Zod Validation)
    Given "Member User" đã đăng nhập
    When "Member User" gửi yêu cầu PATCH "/api/cards/:id/move" với payload rỗng "{}"
    Then API trả về mã trạng thái HTTP 400 Bad Request
    And Thông báo lỗi chứa "targetListId hoặc listId là bắt buộc"

  Scenario: Thất bại khi prevKey và nextKey bị trùng nhau (Zod Validation)
    Given "Member User" đã đăng nhập
    When "Member User" gửi yêu cầu PATCH "/api/cards/:id/move" với prevKey là "a0" và nextKey cũng là "a0"
    Then API trả về mã trạng thái HTTP 400 Bad Request
    And Thông báo lỗi là "prevKey và nextKey không được trùng nhau"

  Scenario: Bảo toàn dữ liệu khi xảy ra lỗi hệ thống
    Given "Member User" đã đăng nhập
    And Hệ thống gặp sự cố cơ sở dữ liệu khi đang thực hiện transaction di chuyển thẻ
    When "Member User" gửi yêu cầu PATCH "/api/cards/:id/move"
    Then API trả về mã trạng thái HTTP 500 Internal Server Error
    And Thông báo lỗi là "Đã xảy ra lỗi trong quá trình di chuyển thẻ. Vui lòng thử lại sau."
    And Vị trí và danh sách của thẻ được rollback nguyên trạng
