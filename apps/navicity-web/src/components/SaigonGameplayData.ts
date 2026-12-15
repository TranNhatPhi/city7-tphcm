import type { CharacterId } from "./SaigonCharacterRig";
import type { LandmarkDto, VehicleId, WeatherStateDto } from "@/types/navicity";

export interface SaigonShopItem {
  id: string;
  name: string;
  priceVnd: number;
  emoji: string;
  description: string;
  nitroRefill: number;
}

export const SAIGON_STREET_FOOD_MENU: SaigonShopItem[] = [
  {
    id: "ca_phe_sua_da",
    name: "Cà Phê Sữa Đá",
    priceVnd: 25_000,
    emoji: "☕",
    description: "Tỉnh táo tức thì · Nạp đầy 100% Nitro & năng lượng lái xe",
    nitroRefill: 100,
  },
  {
    id: "banh_mi_saigon",
    name: "Bánh Mì Sài Gòn",
    priceVnd: 30_000,
    emoji: "🥖",
    description: "Đặc sản giòn rụm đầu hẻm · Nạp +70% Nitro",
    nitroRefill: 70,
  },
  {
    id: "pho_bo_tai",
    name: "Phở Bò Tái Nạm",
    priceVnd: 55_000,
    emoji: "🍜",
    description: "Bữa ăn ấm bụng sau cơn mưa Sài Gòn · Nạp đầy 100% Nitro",
    nitroRefill: 100,
  },
  {
    id: "nuoc_mia_tac",
    name: "Nước Mía Tắc",
    priceVnd: 15_000,
    emoji: "🧃",
    description: "Giải nhiệt nắng 33°C Quận 1 · Nạp +45% Nitro",
    nitroRefill: 45,
  },
];

export interface MissionStep {
  label: string;
  landmarkId: string;
  offsetX: number;
  offsetZ: number;
  x: number;
  z: number;
}

export interface SaigonMission {
  id: string;
  title: string;
  subtitle: string;
  recommendedCharacter: CharacterId;
  recommendedVehicle: VehicleId;
  rewardVnd: number;
  safeDrivingBonusVnd: number;
  accentHex: string;
  steps: MissionStep[];
}

export interface MissionProgress {
  missionId: string;
  stepIndex: number;
  startedLicensePoints: number;
}

/**
 * Generates 4 authentic, non-violent, Vietnam-law-compliant urban missions anchored to real OSM landmarks!
 */
export function buildSaigonMissions(landmarks: LandmarkDto[]): SaigonMission[] {
  const byId = new Map(landmarks.map((l) => [l.id, l]));
  const resolveStep = (
    label: string,
    landmarkId: string,
    offsetX: number,
    offsetZ: number,
    fallbackX: number,
    fallbackZ: number
  ): MissionStep => {
    const lm = byId.get(landmarkId);
    return {
      label,
      landmarkId,
      offsetX,
      offsetZ,
      x: (lm ? lm.x : fallbackX) + offsetX,
      z: (lm ? lm.z : fallbackZ) + offsetZ,
    };
  };

  return [
    {
      id: "shipper-le-loi",
      title: "Giao Cà Phê Xuyên Trung Tâm Q.1",
      subtitle: "Khang nhận cà phê gần Chợ Bến Thành, chạy xe máy giao tới Bitexco & Nhà hát TP",
      recommendedCharacter: "khang",
      recommendedVehicle: "motorbike",
      rewardVnd: 350_000,
      safeDrivingBonusVnd: 150_000,
      accentHex: "#10b981",
      steps: [
        resolveStep("Nhận cà phê sữa đá tại Chợ Bến Thành", "ben-thanh", 38, -52, 38, -52),
        resolveStep("Giao đơn tới Bitexco Financial Tower", "bitexco", -46, -24, 662, 61),
        resolveStep("Hoàn tất giao hàng tại Nhà hát Thành phố", "opera-house", -36, 34, 530, -456),
      ],
    },
    {
      id: "minh-urban-survey",
      title: "Khảo Sát Đô Thị: Q.1 → Cầu Ba Son → Landmark 81",
      subtitle: "Minh lái Saigon Lux GT khảo sát trục đại lộ trung tâm sang khu Tân Cảng Bình Thạnh",
      recommendedCharacter: "minh",
      recommendedVehicle: "vinfast",
      rewardVnd: 600_000,
      safeDrivingBonusVnd: 250_000,
      accentHex: "#38bdf8",
      steps: [
        resolveStep("Khảo sát Công xã Paris – Nhà thờ Đức Bà", "notre-dame", 42, 38, 147, -770),
        resolveStep("Kiểm tra lưu lượng đầu Cầu Ba Son", "ba-son-bridge", -68, 28, 1217, -942),
        resolveStep("Về đích tại Landmark 81 (Tân Cảng)", "landmark-81", -62, 42, 2538, -2450),
      ],
    },
    {
      id: "long-traffic-patrol",
      title: "Tuần Tra An Toàn Giao Thông (Q.1 – Q.3 – Bình Thạnh)",
      subtitle: "Long điều phối tuần tra mô phỏng qua Dinh Độc Lập, Hồ Con Rùa & Ngã tư Hàng Xanh",
      recommendedCharacter: "long",
      recommendedVehicle: "police",
      rewardVnd: 500_000,
      safeDrivingBonusVnd: 200_000,
      accentHex: "#f59e0b",
      steps: [
        resolveStep("Kiểm tra trục Lê Duẩn – Dinh Độc Lập", "independence-palace", 52, 46, -246, -450),
        resolveStep("Tuần tra vòng xoay Hồ Con Rùa (Q.3)", "turtle-lake", 36, 28, -198, -1105),
        resolveStep("Giám sát kẹt xe tại Ngã tư Hàng Xanh", "hang-xanh", -45, 42, 1413, -3140),
      ],
    },
    {
      id: "supercar-grand-tour",
      title: "Grand Tour TP.HCM Chuẩn Luật Giao Thông",
      subtitle: "Lái Saigon Turismo R thưởng ngoạn các biểu tượng Sài Gòn mà không bị trừ điểm GPLX",
      recommendedCharacter: "minh",
      recommendedVehicle: "supercar",
      rewardVnd: 800_000,
      safeDrivingBonusVnd: 400_000,
      accentHex: "#6366f1",
      steps: [
        resolveStep("Xuất phát trước Chợ Bến Thành", "ben-thanh", 44, -46, 44, -46),
        resolveStep("Ghé Thảo Cầm Viên Sài Gòn", "saigon-zoo", -55, 58, 740, -1620),
        resolveStep("Về đích tại Cầu Sài Gòn", "saigon-bridge", -95, 22, 2970, -2900),
      ],
    },
    {
      id: "cho-lon-thu-thiem-express",
      title: "Hành Trình Liên Quận: Chợ Lớn Q.5 → Bến Nhà Rồng → Thủ Thiêm",
      subtitle: "Khang khám phá toàn bộ bản đồ mở rộng V2 (8 quận trung tâm TP.HCM ~93 km²)",
      recommendedCharacter: "khang",
      recommendedVehicle: "vinfast",
      rewardVnd: 950_000,
      safeDrivingBonusVnd: 450_000,
      accentHex: "#ec4899",
      steps: [
        resolveStep("Xuất phát tại Chợ Bình Tây (Chợ Lớn Q.5)", "cho-lon", 52, -38, -5065, 2500),
        resolveStep("Đi qua Ngã 6 Cộng Hòa (Q.1 – Q.3 – Q.5 – Q.10)", "nga-6-cong-hoa", 38, -32, -1700, 940),
        resolveStep("Check-in Bến Nhà Rồng (Quận 4)", "nha-rong", -44, -22, 920, 445),
        resolveStep("Về đích Công viên Bờ sông Thủ Thiêm", "thu-thiem-park", -36, 26, 2000, -240),
      ],
    },
  ];
}

export const NPC_ARCHETYPE_NAMES: Record<number, string> = {
  0: "Nhân viên văn phòng Quận 1",
  1: "Shipper công nghệ Sài Gòn",
  2: "Cô bán hàng đội Nón Lá",
  3: "Cô gái mặc Áo Dài",
  4: "Bạn trẻ Sài Gòn",
  5: "Cư dân khu phố",
};

/**
 * Generates authentic, polite, context-aware Saigon Vietnamese dialogue reacting to weather, time & character!
 */
export function buildSaigonNpcDialogue(
  archetype: number,
  characterId: CharacterId,
  weather: WeatherStateDto,
  secondsOfDay: number
): { speaker: string; lines: string[]; tip: string } {
  const speaker = NPC_ARCHETYPE_NAMES[archetype] ?? "Người dân TP.HCM";
  const hour = (secondsOfDay / 3600) % 24;
  const isRaining = weather.rain_intensity > 0.15;
  const isRushHour = (hour >= 7 && hour <= 9) || (hour >= 16.5 && hour <= 19);
  const isNight = hour >= 19 || hour < 5.5;

  const charGreeting =
    characterId === "minh"
      ? "Chào anh Minh! Hôm nay nhìn anh diện vest bảnh quá."
      : characterId === "khang"
        ? "Ê Khang! Hôm nay chạy đường nào tránh kẹt xe đó?"
        : "Chào anh Long! Mới từ bên Cầu Ba Son qua hả anh?";

  if (archetype === 1) {
    return {
      speaker,
      lines: [
        charGreeting,
        isRaining
          ? "Trời mưa Sài Gòn trơn lắm, tụi mình phải trùm áo mưa chạy chậm cho an toàn, đường ướt phanh dễ trượt."
          : isRushHour
            ? "Giờ cao điểm ngoài đại lộ đông quá, mình toàn rẽ qua mấy con hẻm thông Q.1 – Q.3 cho kịp giao cà phê!"
            : "Đơn cà phê sữa đá quanh Bitexco nổ liên tục luôn. Nhớ dừng đúng vạch đèn đỏ nha, Nghị định 168 phạt gắt lắm đó!",
      ],
      tip: "Mẹo đô thị: Xe máy nhỏ gọn có thể luồn qua 7.300+ hẻm thông tránh ùn tắc.",
    };
  }

  if (archetype === 2) {
    return {
      speaker,
      lines: [
        "Ghé làm ly cà phê sữa đá hay ổ bánh mì giòn không con?",
        isRaining
          ? "Mưa lớn quá cô kéo dù che lại rồi, lát tạnh nắng lên cô lại dọn hàng ra vỉa hè bán tiếp."
          : isNight
            ? "Tối mát trời đi dạo quanh Bến Thành với Nguyễn Huệ đông vui lắm con ơi."
            : "Sáng Sài Gòn ăn ổ bánh mì uống ly nước mía tắc là đủ năng lượng chạy cả ngày!",
      ],
      tip: "Mẹo: Ghé các quán dù màu cam gần vỉa hè bấm [E] để mua đồ ăn nạp 100% Nitro.",
    };
  }

  if (archetype === 3) {
    return {
      speaker,
      lines: [
        charGreeting,
        isRaining
          ? "Trời đổ mưa bất chợt đúng kiểu Sài Gòn luôn, mình đang tìm mái hiên gần Nhà thờ Đức Bà trú tạm."
          : isNight
            ? "Buổi tối nhìn ánh đèn Bitexco và các tòa cao ốc Quận 1 lên đèn đẹp quá!"
            : "Hôm nay nắng đẹp, mình đang dạo bộ chụp ảnh quanh Công viên 30/4 và Nhà hát Thành phố.",
      ],
      tip: "Mẹo: Nhấn 21:00 trên bảng thời gian để ngắm Sài Gòn lên đèn lung linh.",
    };
  }

  if (archetype === 0) {
    return {
      speaker,
      lines: [
        charGreeting,
        isRushHour
          ? "Đang giờ tan tầm, kẹt nhẹ ngay khúc Lê Lợi – Pasteur. May mà hệ thống đèn tín hiệu điều phối khá ổn."
          : "Khu trung tâm Bến Nghé buổi trưa nhiều quán cơm văn phòng và cà phê vỉa hè tiện lợi lắm.",
      ],
      tip: "Mẹo quy hoạch: Bật Heatmap kẹt xe ở bảng bên trái để xem mật độ giao thông thời gian thực.",
    };
  }

  return {
    speaker,
    lines: [
      charGreeting,
      isRaining
        ? "Mưa chiều Sài Gòn mát hẳn ra, giảm từ 32°C xuống còn hơn 24°C luôn đó!"
        : "Sài Gòn lúc nào cũng nhộn nhịp! Chạy xe nhớ đội mũ bảo hiểm và tuân thủ tốc độ nội đô 60 km/h nha!",
    ],
    tip: "Mẹo: Giữ đủ 12/12 điểm GPLX khi hoàn thành nhiệm vụ để nhận thêm Thưởng An toàn Giao thông!",
  };
}
