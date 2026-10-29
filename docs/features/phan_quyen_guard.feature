@PBI-009 @fixture
Feature: Phân quyền theo từng Board
  Role do backend đọc từ membership theo userId và Board thực tế.
  Các scenario hiện chạy bằng reader giả, service và route fixture; chưa phải API thật.

  Scenario Outline: Admin quản lý thành viên bằng action <action>
    Given actor có role "Admin" trên Board "board-a"
    When gọi service với action "<action>" trên tài nguyên mặc định
    Then kết quả là 200
    And callback nghiệp vụ được gọi 1 lần

    Examples:
      | action              |
      | board.member.add    |
      | board.member.remove |

  Scenario Outline: Member được thao tác List và Card bằng action <action>
    Given actor có role "Member" trên Board "board-a"
    When gọi service với action "<action>" trên tài nguyên mặc định
    Then kết quả là 200
    And callback nghiệp vụ được gọi 1 lần

    Examples:
      | action      |
      | list.create |
      | list.update |
      | list.delete |
      | card.create |
      | card.update |
      | card.delete |

  Scenario: Member không được xóa Board khi gọi service trực tiếp
    Given actor có role "Member" trên Board "board-a"
    When gọi service với action "board.delete" trên tài nguyên mặc định
    Then kết quả là 403
    And callback nghiệp vụ được gọi 0 lần

  Scenario Outline: Observer gọi API ghi trực tiếp bằng action <action>
    Given actor có role "Observer" trên Board "board-a"
    When gọi API fixture với action "<action>" và tài nguyên "<resource>" qua Board "board-a"
    Then kết quả là 403
    And callback nghiệp vụ được gọi 0 lần

    Examples:
      | action      | resource |
      | card.create | list-a   |
      | card.update | card-a   |
      | board.delete| board-a  |

  Scenario Outline: Observer được đọc bằng action <action>
    Given actor có role "Observer" trên Board "board-a"
    When gọi service với action "<action>" trên tài nguyên mặc định
    Then kết quả là 200
    And callback nghiệp vụ được gọi 1 lần

    Examples:
      | action     |
      | board.read |
      | list.read  |
      | card.read  |

  Scenario: Không có membership thì service từ chối
    Given actor đã xác thực nhưng không có membership trên Board
    When gọi service với action "board.read" trên tài nguyên mặc định
    Then kết quả là 403
    And callback nghiệp vụ được gọi 0 lần

  Scenario Outline: Không dùng quyền Board A cho tài nguyên Board B với action <action>
    Given actor có role "Admin" trên Board "board-a"
    When gọi API fixture với action "<action>" và tài nguyên "<resource>" qua Board "board-a"
    Then kết quả là 403
    And callback nghiệp vụ được gọi 0 lần

    Examples:
      | action      | resource |
      | list.update | list-b   |
      | card.update | card-b   |
      | card.create | list-b   |

  Scenario: Role backend không hợp lệ thì mặc định từ chối
    Given actor có role "Owner" trên Board "board-a"
    When gọi service với action "board.delete" trên tài nguyên mặc định
    Then kết quả là 403
    And callback nghiệp vụ được gọi 0 lần

  Scenario: Thiếu actor đã xác thực thì trả 401
    Given không có actor đã xác thực
    When gọi service với action "board.read" trên tài nguyên mặc định
    Then kết quả là 401
    And callback nghiệp vụ được gọi 0 lần
