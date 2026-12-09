/**
 * Tiny Seek — hidden-object stages.
 *
 * Coordinates are pixels of the source image (`size` wide × `height` tall;
 * `height` defaults to `size` for square scenes).
 * A target may have several boxes: tapping any one of them counts
 * (e.g. two identical spatulas hanging side by side).
 * Box format: [x0, y0, x1, y1].
 *
 * To annotate a new scene, open /seek?edit in dev: drag boxes on the image,
 * name them, and copy the generated JSON here.
 */
export type SeekBox = [number, number, number, number];

export interface SeekTarget {
    name: string;
    boxes: SeekBox[];
}

export interface SeekStage {
    id: string;
    title: string;
    image: string;
    /** source image width in px */
    size: number;
    /** source image height in px (defaults to `size`) */
    height?: number;
    /** flat background colour of the screen */
    bg: string;
    targets: SeekTarget[];
}

export const SEEK_STAGES: SeekStage[] = [
    {
        id: 's02',
        title: '여름 해변',
        image: '/images/seek/s02.webp',
        size: 1024,
        height: 1434,
        bg: '#4fb3e0',
        targets: [
            { name: '불가사리', boxes: [[52, 1282, 217, 1420]] },
            { name: '게', boxes: [[450, 1284, 644, 1434]] },
            { name: '비치볼', boxes: [[795, 620, 946, 768]] },
            { name: '모래 양동이', boxes: [[14, 944, 153, 1085]] },
            { name: '수박', boxes: [[440, 870, 574, 938], [513, 765, 557, 809]] },
            { name: '튜브', boxes: [[399, 267, 580, 354]] },
            { name: '소라', boxes: [[803, 1305, 957, 1429]] },
            { name: '돛단배', boxes: [[335, 67, 473, 204]] },
        ],
    },
    {
        id: 's01',
        title: '공원 소풍',
        image: '/images/seek/s01.webp',
        size: 1024,
        height: 1434,
        bg: '#5fc98a',
        targets: [
            { name: '축구공', boxes: [[49, 844, 177, 961]] },
            { name: '선글라스', boxes: [[489, 1265, 661, 1330]] },
            { name: '샌드위치', boxes: [[463, 802, 563, 879]] },
            { name: '아이스크림', boxes: [[610, 749, 670, 854]] },
            { name: '자전거', boxes: [[696, 295, 1000, 492]] },
            { name: '나비', boxes: [[134, 9, 253, 102]] },
            { name: '물뿌리개', boxes: [[51, 1223, 294, 1387]] },
            { name: '밀짚모자', boxes: [[157, 609, 413, 766]] },
        ],
    },
    {
        id: 's03',
        title: '동네 빵집',
        image: '/images/seek/s03.webp',
        size: 1024,
        height: 1434,
        bg: '#e0a35b',
        targets: [
            { name: '크루아상', boxes: [[329, 72, 458, 141]] },
            { name: '도넛', boxes: [[554, 178, 671, 253]] },
            { name: '바게트', boxes: [[462, 286, 683, 349]] },
            { name: '컵케이크', boxes: [[641, 753, 732, 867]] },
            { name: '밀대', boxes: [[385, 654, 623, 701]] },
            { name: '거품기', boxes: [[290, 374, 350, 517]] },
            { name: '딸기 케이크', boxes: [[450, 752, 615, 867]] },
            { name: '프레첼', boxes: [[316, 890, 447, 976]] },
            { name: '쿠키', boxes: [[591, 899, 691, 976]] },
        ],
    },
    {
        id: 's04',
        title: '시골 농장',
        image: '/images/seek/s04.webp',
        size: 1024,
        height: 1434,
        bg: '#8cc152',
        targets: [
            { name: '달걀', boxes: [[186, 1269, 260, 1321]] },
            { name: '우유통', boxes: [[551, 518, 656, 675]] },
            { name: '해바라기', boxes: [[5, 388, 133, 512]] },
            { name: '호박', boxes: [[612, 1186, 777, 1340]] },
            { name: '옥수수', boxes: [[896, 779, 957, 895]] },
            { name: '손수레', boxes: [[201, 749, 514, 948]] },
            { name: '허수아비', boxes: [[5, 545, 270, 888]] },
            { name: '말굽', boxes: [[676, 260, 746, 335]] },
            { name: '풍향계', boxes: [[484, 0, 639, 113]] },
        ],
    },
    {
        id: 's05',
        title: '장난감 방',
        image: '/images/seek/s05.webp',
        size: 1024,
        height: 1434,
        bg: '#b08be0',
        targets: [
            { name: '곰인형', boxes: [[136, 428, 315, 645]] },
            { name: '로봇', boxes: [[685, 192, 802, 358]] },
            { name: '공룡', boxes: [[19, 926, 257, 1201]] },
            { name: '북', boxes: [[455, 968, 625, 1136]] },
            { name: '알람시계', boxes: [[860, 84, 963, 199]] },
            { name: '장난감 기차', boxes: [[564, 1249, 1012, 1403]] },
            { name: '탁상 램프', boxes: [[799, 459, 974, 678]] },
            { name: '토끼 슬리퍼', boxes: [[46, 1248, 329, 1424]] },
        ],
    },
    {
        id: 's07',
        title: '바닷속 탐험',
        image: '/images/seek/s07.webp',
        size: 1024,
        height: 1434,
        bg: '#2f7fc4',
        targets: [
            { name: '문어', boxes: [[32, 527, 300, 732]] },
            { name: '해마', boxes: [[885, 240, 974, 411]] },
            { name: '바다거북', boxes: [[466, 72, 697, 214]] },
            { name: '해파리', boxes: [[791, 0, 924, 186]] },
            { name: '보물상자', boxes: [[58, 1082, 333, 1334]] },
            { name: '닻', boxes: [[613, 821, 800, 1040]] },
            { name: '진주조개', boxes: [[450, 1245, 622, 1385]] },
            { name: '잠수 헬멧', boxes: [[246, 796, 415, 969]] },
            { name: '복어', boxes: [[61, 79, 183, 175]] },
            { name: '게', boxes: [[753, 1260, 961, 1404]] },
        ],
    },
    {
        id: 's08',
        title: '기차역',
        image: '/images/seek/s08.webp',
        size: 1024,
        height: 1434,
        bg: '#d9735b',
        targets: [
            { name: '벽시계', boxes: [[123, 69, 257, 213]] },
            { name: '신문', boxes: [[470, 552, 600, 662]] },
            { name: '카메라', boxes: [[202, 715, 275, 781]] },
            { name: '꽃다발', boxes: [[621, 413, 699, 526]] },
            { name: '커피컵', boxes: [[163, 481, 228, 532]] },
            { name: '지도', boxes: [[334, 1001, 493, 1074]] },
            { name: '기타', boxes: [[54, 1058, 213, 1371]] },
            { name: '강아지', boxes: [[712, 1139, 852, 1296]] },
            { name: '바이올린', boxes: [[750, 657, 897, 737]] },
            { name: '종이비행기', boxes: [[815, 75, 899, 125]] },
        ],
    },
    {
        id: 's06',
        title: '숲속 캠핑',
        image: '/images/seek/s06.webp',
        size: 1024,
        height: 1434,
        bg: '#3f9e6e',
        targets: [
            { name: '랜턴', boxes: [[130, 144, 203, 292]] },
            { name: '마시멜로', boxes: [[620, 517, 715, 606]] },
            { name: '나침반', boxes: [[548, 840, 619, 918]] },
            { name: '쌍안경', boxes: [[160, 524, 260, 574]] },
            { name: '도토리', boxes: [[105, 1146, 163, 1213]] },
            { name: '다람쥐', boxes: [[155, 14, 310, 144]] },
            { name: '배낭', boxes: [[870, 616, 1015, 796]] },
            { name: '냄비', boxes: [[509, 584, 617, 684]] },
            { name: '손전등', boxes: [[341, 990, 445, 1030]] },
            { name: '솔방울', boxes: [[840, 1106, 917, 1186], [717, 1389, 791, 1434]] },
        ],
    },
    {
        id: 's09',
        title: '눈 내리는 마을',
        image: '/images/seek/s09.webp',
        size: 1024,
        height: 1434,
        bg: '#6fa8dc',
        targets: [
            { name: '눈사람', boxes: [[672, 297, 802, 463]] },
            { name: '벙어리장갑', boxes: [[47, 954, 148, 1007]] },
            { name: '목도리', boxes: [[840, 383, 906, 479]] },
            { name: '썰매', boxes: [[720, 1208, 992, 1349]] },
            { name: '스케이트', boxes: [[729, 802, 802, 882]] },
            { name: '지팡이사탕', boxes: [[914, 596, 962, 657]] },
            { name: '종', boxes: [[92, 126, 159, 201]] },
            { name: '양초', boxes: [[864, 189, 895, 245]] },
            { name: '진저브레드맨', boxes: [[40, 1158, 123, 1253]] },
            { name: '코코아', boxes: [[360, 1149, 427, 1220]] },
        ],
    },
    {
        id: 'market',
        title: '북적북적 벼룩시장',
        image: '/images/seek/market.webp',
        size: 1024,
        height: 1434,
        bg: '#e8735a',
        targets: [
            { name: '우산', boxes: [[15, 413, 88, 571]] },
            { name: '왕관', boxes: [[829, 354, 917, 413]] },
            { name: '트럼펫', boxes: [[833, 446, 967, 500]] },
            { name: '돋보기', boxes: [[179, 583, 271, 629]] },
            { name: '모래시계', boxes: [[533, 625, 596, 721]] },
            { name: '연', boxes: [[658, 0, 779, 134]] },
            { name: '빨간 풍선', boxes: [[903, 118, 985, 236]] },
            { name: '찻주전자', boxes: [[405, 648, 527, 738]] },
            { name: '바나나', boxes: [[62, 856, 175, 923]] },
            { name: '당근', boxes: [[80, 1046, 155, 1141]] },
            { name: '버섯', boxes: [[82, 1189, 165, 1264]] },
            { name: '물고기', boxes: [[404, 1141, 558, 1196]] },
            { name: '안경', boxes: [[704, 902, 800, 944]] },
            { name: '회중시계', boxes: [[806, 862, 918, 971]] },
            { name: '장화', boxes: [[712, 1068, 821, 1198]] },
        ],
    },
    {
        id: 's11',
        title: '꽃 피는 정원',
        image: '/images/seek/s11.webp',
        size: 1024,
        height: 1434,
        bg: '#7cc46b',
        targets: [
            { name: '달팽이', boxes: [[56, 168, 174, 252]] },
            { name: '무당벌레', boxes: [[98, 916, 161, 958]] },
            { name: '모종삽', boxes: [[291, 1034, 466, 1094]] },
            { name: '장화', boxes: [[812, 892, 949, 1019]] },
            { name: '새집', boxes: [[285, 80, 407, 195]] },
            { name: '선인장', boxes: [[609, 289, 671, 393]] },
            { name: '당근', boxes: [[349, 736, 391, 885]] },
            { name: '꿀벌', boxes: [[871, 0, 966, 85]] },
            { name: '개구리', boxes: [[748, 1194, 850, 1296]] },
            { name: '전지가위', boxes: [[846, 658, 945, 736]] },
        ],
    },
    {
        id: 's12',
        title: '두근두근 동물원',
        image: '/images/seek/s12.webp',
        size: 1024,
        height: 1434,
        bg: '#e3ad48',
        targets: [
            { name: '판다', boxes: [[868, 8, 964, 133]] },
            { name: '플라밍고', boxes: [[386, 427, 494, 580]] },
            { name: '코알라', boxes: [[99, 0, 190, 105]] },
            { name: '앵무새', boxes: [[385, 5, 470, 148]] },
            { name: '펭귄', boxes: [[137, 1156, 213, 1266]] },
            { name: '얼룩말', boxes: [[790, 601, 998, 726]] },
            { name: '하마', boxes: [[777, 443, 977, 534]] },
            { name: '사자', boxes: [[43, 518, 218, 650]] },
            { name: '낙타', boxes: [[81, 144, 298, 305]] },
            { name: '바나나', boxes: [[638, 982, 718, 1051]] },
            { name: '물병', boxes: [[881, 1155, 923, 1251]] },
        ],
    },
    {
        id: 's10',
        title: '신나는 놀이공원',
        image: '/images/seek/s10.webp',
        size: 1024,
        height: 1434,
        bg: '#ef7fa6',
        targets: [
            { name: '솜사탕', boxes: [[128, 697, 203, 797]] },
            { name: '팝콘', boxes: [[824, 470, 901, 560], [905, 454, 1000, 559]] },
            { name: '핫도그', boxes: [[330, 842, 405, 885]] },
            { name: '바람개비', boxes: [[278, 171, 380, 299]] },
            { name: '막대사탕', boxes: [[170, 1129, 231, 1249]] },
            { name: '마술 모자', boxes: [[38, 889, 153, 976]] },
            { name: '트럼펫', boxes: [[332, 1157, 471, 1225]] },
            { name: '왕관', boxes: [[804, 1123, 905, 1195]] },
            { name: '물총', boxes: [[734, 975, 826, 1050]] },
            { name: '고무 오리', boxes: [[756, 839, 811, 882], [802, 834, 851, 868], [864, 835, 935, 890], [956, 839, 1009, 875]] },
        ],
    },
    {
        id: 's13',
        title: '우주 정거장',
        image: '/images/seek/s13.webp',
        size: 1024,
        height: 1434,
        bg: '#5b5fb0',
        targets: [
            { name: '로켓', boxes: [[59, 75, 118, 154]] },
            { name: '우주 헬멧', boxes: [[726, 713, 851, 838]] },
            { name: '인공위성', boxes: [[803, 106, 947, 173]] },
            { name: '외계인', boxes: [[782, 851, 901, 992]] },
            { name: '비행접시', boxes: [[730, 309, 824, 368]] },
            { name: '망원경', boxes: [[84, 382, 232, 552]] },
            { name: '토성', boxes: [[448, 313, 559, 380]] },
            { name: '초승달', boxes: [[170, 292, 230, 353], [730, 389, 860, 509]] },
            { name: '렌치', boxes: [[395, 1240, 547, 1320]] },
            { name: '무전기', boxes: [[576, 1159, 651, 1307]] },
            { name: '자석', boxes: [[768, 1236, 867, 1319]] },
            { name: '지구본', boxes: [[507, 696, 613, 842], [400, 389, 600, 464]] },
        ],
    },
    {
        id: 's14',
        title: '해적선 대모험',
        image: '/images/seek/s14.webp',
        size: 1024,
        height: 1434,
        bg: '#c98a52',
        targets: [
            { name: '황금 잔', boxes: [[176, 727, 234, 799]] },
            { name: '앵무새', boxes: [[808, 41, 925, 194]] },
            { name: '갈고리', boxes: [[265, 254, 335, 349]] },
            { name: '조타륜', boxes: [[390, 309, 600, 531]] },
            { name: '대포', boxes: [[730, 479, 952, 646]] },
            { name: '열쇠', boxes: [[722, 931, 805, 971]] },
            { name: '해적 칼', boxes: [[640, 619, 695, 766]] },
            { name: '유리병 편지', boxes: [[830, 1031, 980, 1112]] },
            { name: '원숭이', boxes: [[50, 527, 210, 679]] },
            { name: '생선뼈', boxes: [[85, 1114, 200, 1169]] },
            { name: '모래시계', boxes: [[779, 321, 849, 419]] },
        ],
    },
    {
        id: 's16',
        title: '달콤한 과자 나라',
        image: '/images/seek/s16.webp',
        size: 1024,
        height: 1434,
        bg: '#f39ab9',
        targets: [
            { name: '젤리곰', boxes: [[152, 203, 231, 299]] },
            { name: '초콜릿', boxes: [[457, 629, 568, 687]] },
            { name: '마카롱', boxes: [[756, 329, 834, 387]] },
            { name: '푸딩', boxes: [[204, 626, 302, 684], [773, 1319, 843, 1394]] },
            { name: '와플', boxes: [[700, 207, 790, 295]] },
            { name: '체리', boxes: [[731, 606, 808, 684], [583, 1019, 645, 1067]] },
            { name: '껌볼 기계', boxes: [[83, 1, 202, 180]] },
            { name: '아이스바', boxes: [[96, 1035, 174, 1159]] },
            { name: '롤케이크', boxes: [[733, 749, 875, 832]] },
            { name: '파이', boxes: [[298, 1238, 429, 1319]] },
            { name: '꿀단지', boxes: [[823, 49, 939, 172]] },
        ],
    },
    {
        id: 's17',
        title: '공룡 박물관',
        image: '/images/seek/s17.webp',
        size: 1024,
        height: 1434,
        bg: '#a8a35a',
        targets: [
            { name: '공룡알', boxes: [[84, 313, 134, 366], [170, 404, 209, 457]] },
            { name: '암모나이트', boxes: [[64, 398, 143, 470], [20, 82, 75, 132], [18, 407, 57, 473]] },
            { name: '매머드', boxes: [[807, 320, 997, 460]] },
            { name: '화산 모형', boxes: [[248, 701, 462, 808]] },
            { name: '곡괭이', boxes: [[105, 926, 187, 1040]] },
            { name: '트리케라톱스', boxes: [[680, 496, 1004, 689]] },
            { name: '익룡', boxes: [[527, 0, 757, 130]] },
            { name: '도도새', boxes: [[77, 1174, 213, 1330]] },
            { name: '자수정', boxes: [[851, 785, 964, 865], [348, 318, 417, 375]] },
            { name: '스테고사우루스', boxes: [[402, 836, 712, 963]] },
            { name: '붓', boxes: [[745, 1228, 800, 1305], [836, 1187, 900, 1251]] },
        ],
    },
    {
        id: 's15',
        title: '조용한 도서관',
        image: '/images/seek/s15.webp',
        size: 1024,
        height: 1434,
        bg: '#4fa39a',
        targets: [
            { name: '부엉이', boxes: [[68, 42, 140, 132]] },
            { name: '깃펜', boxes: [[258, 892, 358, 1078]] },
            { name: '사다리', boxes: [[816, 211, 975, 616]] },
            { name: '고양이', boxes: [[685, 786, 815, 864]] },
            { name: '사과', boxes: [[650, 1016, 704, 1074]] },
            { name: '체스 말', boxes: [[425, 278, 475, 353]] },
            { name: '종이학', boxes: [[167, 366, 250, 416]] },
            { name: '타자기', boxes: [[616, 370, 705, 449]] },
            { name: '헤드폰', boxes: [[110, 466, 188, 545]] },
            { name: '스테이플러', boxes: [[671, 1097, 771, 1153]] },
            { name: '어항', boxes: [[579, 170, 683, 257]] },
        ],
    },
    {
        id: 's18',
        title: '뚝딱뚝딱 공사장',
        image: '/images/seek/s18.webp',
        size: 1024,
        height: 1434,
        bg: '#f0a63a',
        targets: [
            { name: '레미콘', boxes: [[730, 419, 995, 582]] },
            { name: '굴착기', boxes: [[127, 611, 490, 864], [10, 709, 80, 829]] },
            { name: '망치', boxes: [[799, 731, 894, 778], [804, 117, 836, 151]] },
            { name: '톱', boxes: [[623, 1032, 745, 1073]] },
            { name: '공구함', boxes: [[869, 985, 1004, 1052]] },
            { name: '전동드릴', boxes: [[110, 381, 187, 448]] },
            { name: '페인트 롤러', boxes: [[117, 221, 181, 284]] },
            { name: '줄자', boxes: [[801, 851, 917, 908]] },
            { name: '수평계', boxes: [[280, 886, 373, 920]] },
            { name: '도시락', boxes: [[373, 1223, 452, 1283]] },
            { name: '보온병', boxes: [[463, 1192, 501, 1281]] },
            { name: '비둘기', boxes: [[107, 16, 177, 79]] },
        ],
    },
    {
        id: 's19',
        title: '마법사의 성',
        image: '/images/seek/s19.webp',
        size: 1024,
        height: 1434,
        bg: '#7a52b8',
        targets: [
            { name: '수정구슬', boxes: [[420, 1050, 523, 1179]] },
            { name: '마법봉', boxes: [[537, 1094, 653, 1166]] },
            { name: '빗자루', boxes: [[69, 629, 172, 879]] },
            { name: '검은 고양이', boxes: [[337, 745, 419, 845]] },
            { name: '가마솥', boxes: [[430, 652, 582, 824]] },
            { name: '아기 용', boxes: [[115, 57, 275, 187]] },
            { name: '유니콘', boxes: [[698, 89, 853, 230]] },
            { name: '박쥐', boxes: [[122, 0, 234, 45]] },
            { name: '거미', boxes: [[838, 30, 908, 84]] },
            { name: '유령', boxes: [[859, 108, 943, 198]] },
            { name: '기사 투구', boxes: [[62, 254, 172, 373]] },
            { name: '방패', boxes: [[67, 399, 173, 515]] },
            { name: '하프', boxes: [[857, 384, 963, 520]] },
            { name: '손거울', boxes: [[878, 791, 959, 904]] },
            { name: '마법 양탄자', boxes: [[737, 1300, 1018, 1434]] },
        ],
    },
    {
        id: 's22',
        title: '정글 탐험',
        image: '/images/seek/s22.webp',
        size: 1024,
        height: 1434,
        bg: '#5aa83a',
        targets: [
            { name: '투칸', boxes: [[463, 9, 612, 166]] },
            { name: '카멜레온', boxes: [[808, 39, 938, 139]] },
            { name: '고릴라', boxes: [[798, 349, 950, 524]] },
            { name: '나무늘보', boxes: [[72, 19, 207, 149]] },
            { name: '호랑이', boxes: [[34, 694, 272, 797]] },
            { name: '초록 뱀', boxes: [[55, 1167, 280, 1289]] },
            { name: '악어', boxes: [[557, 991, 870, 1079]] },
            { name: '벌새', boxes: [[734, 133, 850, 224]] },
            { name: '코끼리', boxes: [[622, 584, 905, 787]] },
            { name: '기린', boxes: [[88, 267, 230, 534]] },
            { name: '코코넛', boxes: [[822, 1303, 910, 1389]] },
            { name: '여우원숭이', boxes: [[72, 846, 240, 991]] },
        ],
    },
    {
        id: 's23',
        title: '얼음 나라 북극',
        image: '/images/seek/s23.webp',
        size: 1024,
        height: 1434,
        bg: '#7ec3e6',
        targets: [
            { name: '북극곰', boxes: [[86, 9, 211, 93]] },
            { name: '물범', boxes: [[760, 353, 942, 449], [804, 689, 1010, 797]] },
            { name: '바다코끼리', boxes: [[760, 467, 1016, 621]] },
            { name: '이글루', boxes: [[513, 389, 765, 584]] },
            { name: '북극여우', boxes: [[557, 555, 680, 675]] },
            { name: '일각고래', boxes: [[808, 197, 966, 283]] },
            { name: '범고래', boxes: [[777, 79, 945, 161]] },
            { name: '퍼핀', boxes: [[25, 129, 102, 213]] },
            { name: '낚싯대', boxes: [[622, 747, 805, 927]] },
            { name: '카약', boxes: [[728, 974, 1018, 1101]] },
            { name: '귀마개', boxes: [[315, 545, 420, 626]] },
            { name: '스노우볼', boxes: [[300, 756, 408, 871]] },
        ],
    },
    {
        id: 's21',
        title: '왁자지껄 교실',
        image: '/images/seek/s21.webp',
        size: 1024,
        height: 1434,
        bg: '#e5b85a',
        targets: [
            { name: '주판', boxes: [[644, 360, 766, 465]] },
            { name: '자', boxes: [[592, 1082, 713, 1154]] },
            { name: '가위', boxes: [[99, 935, 176, 1012]] },
            { name: '크레파스', boxes: [[638, 847, 757, 942]] },
            { name: '딱풀', boxes: [[596, 847, 625, 929], [860, 617, 890, 671]] },
            { name: '현미경', boxes: [[894, 61, 970, 167]] },
            { name: '트로피', boxes: [[233, 69, 313, 150]] },
            { name: '팔레트', boxes: [[47, 455, 164, 525]] },
            { name: '필통', boxes: [[339, 1085, 481, 1167]] },
            { name: '리코더', boxes: [[771, 1007, 873, 1168]] },
            { name: '햄스터', boxes: [[891, 403, 962, 463]] },
            { name: '탬버린', boxes: [[389, 365, 498, 417]] },
        ],
    },
    {
        id: 's20',
        title: '신선한 슈퍼마켓',
        image: '/images/seek/s20.webp?v=4',
        size: 1024,
        height: 1434,
        bg: '#5cbf8f',
        targets: [
            { name: '파인애플', boxes: [[210, 0, 281, 96]] },
            { name: '브로콜리', boxes: [[588, 442, 673, 516]] },
            { name: '우유팩', boxes: [[137, 416, 191, 508]] },
            { name: '치즈', boxes: [[80, 543, 151, 602], [50, 427, 140, 507]] },
            { name: '가지', boxes: [[845, 800, 915, 867]] },
            { name: '레몬', boxes: [[352, 877, 505, 947], [900, 412, 968, 487], [640, 1370, 730, 1434]] },
            { name: '휴지', boxes: [[852, 12, 910, 72]] },
            { name: '포도', boxes: [[582, 662, 656, 768]] },
            { name: '파프리카', boxes: [[628, 566, 686, 633]] },
            { name: '케첩', boxes: [[904, 283, 949, 378]] },
            { name: '피클 병', boxes: [[517, 256, 577, 336]] },
        ],
    },
    {
        id: 's24',
        title: '출동! 소방서',
        image: '/images/seek/s24.webp',
        size: 1024,
        height: 1434,
        bg: '#e0574a',
        targets: [
            { name: '소방차', boxes: [[337, 474, 694, 799]] },
            { name: '소화전', boxes: [[894, 1104, 1013, 1312]] },
            { name: '소화기', boxes: [[262, 439, 328, 563]] },
            { name: '도끼', boxes: [[701, 448, 766, 611]] },
            { name: '소방 호스', boxes: [[18, 437, 158, 571], [125, 1297, 276, 1384], [8, 684, 85, 761], [198, 514, 248, 591]] },
            { name: '달마시안', boxes: [[481, 815, 591, 948]] },
            { name: '경광등', boxes: [[610, 0, 681, 63]] },
            { name: '구급상자', boxes: [[656, 873, 752, 950]] },
            { name: '확성기', boxes: [[838, 115, 945, 189]] },
            { name: '고깔', boxes: [[734, 1197, 850, 1327]] },
            { name: '아기 고양이', boxes: [[160, 80, 253, 153]] },
            { name: '농구공', boxes: [[772, 1101, 852, 1180]] },
            { name: '금메달', boxes: [[718, 27, 788, 147]] },
            { name: '방독면', boxes: [[812, 409, 901, 497]] },
        ],
    },
    {
        id: 's25',
        title: '레스토랑 주방',
        image: '/images/seek/s25.webp',
        size: 1024,
        height: 1434,
        bg: '#e98b5a',
        targets: [
            { name: '마늘', boxes: [[799, 839, 859, 901]] },
            { name: '양파', boxes: [[873, 841, 945, 910]] },
            { name: '소금통', boxes: [[642, 742, 695, 832]] },
            { name: '토스터', boxes: [[70, 133, 200, 231]] },
            { name: '믹서기', boxes: [[289, 83, 394, 233]] },
            { name: '오븐 장갑', boxes: [[307, 284, 393, 415]] },
            { name: '뒤집개', boxes: [[424, 273, 479, 446], [873, 272, 928, 446]] },
            { name: '강판', boxes: [[518, 89, 599, 183]] },
            { name: '후추 그라인더', boxes: [[589, 692, 638, 832], [283, 459, 311, 589]] },
            { name: '대나무 찜기', boxes: [[102, 350, 216, 460]] },
        ],
    },
];

const STARS_KEY = 'seek-stars-v1';

export function loadStars(): Record<string, number> {
    try {
        return JSON.parse(localStorage.getItem(STARS_KEY) || '{}');
    } catch {
        return {};
    }
}

export function saveStars(id: string, stars: number) {
    const all = loadStars();
    if ((all[id] ?? 0) >= stars) return;
    all[id] = stars;
    localStorage.setItem(STARS_KEY, JSON.stringify(all));
}

/* ---------- difficulty / scoring ---------- */

/** seconds added to the clear time for every hint used */
export const HINT_PENALTY_SEC = 15;
/** a stage is lost after this many wrong taps */
export const MAX_MISSES = 3;

/**
 * Target time for three stars, from the number and size of the targets:
 * 6 s per object, plus 3 s for each size step below 7 % / 5 % / 3.5 % of the image
 * (relative size = sqrt(box area) / sqrt(image area)).
 */
export function parTime(stage: SeekStage): number {
    const img = Math.sqrt(stage.size * (stage.height ?? stage.size));
    let sec = 0;
    for (const t of stage.targets) {
        const b = t.boxes[0];
        const r = Math.sqrt((b[2] - b[0]) * (b[3] - b[1])) / img;
        sec += 6 + (r < 0.07 ? 3 : 0) + (r < 0.05 ? 3 : 0) + (r < 0.035 ? 3 : 0);
    }
    return Math.round(sec);
}

/** 3 stars within par, 2 within 1.6 × par, otherwise 1 (clearing always earns a star) */
export function starsFor(sec: number, par: number): number {
    return sec <= par ? 3 : sec <= par * 1.6 ? 2 : 1;
}

const PROGRESS_KEY = 'seek-progress-v1';

/** number of stages cleared in order (the next playable stage index) */
export function loadProgress(): number {
    return Math.min(SEEK_STAGES.length - 1, Number(localStorage.getItem(PROGRESS_KEY) || 0) || 0);
}

export function saveProgress(clearedIdx: number) {
    if (clearedIdx + 1 > loadProgress()) localStorage.setItem(PROGRESS_KEY, String(clearedIdx + 1));
}
