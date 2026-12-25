// 전국 택시 요금표. 확인일 2026-12-25.
// 요금이 바뀌면 이 파일만 고치면 됩니다.
//
// fare: [기본요금(원), 기본거리(m), 거리단위(m), 시간단위(초), 단위요금(원)]
// night: [시작시, 끝시, 할증률] (한국시간, 끝시는 포함하지 않음)
// out: 시계외 할증률. both: 심야와 시계외가 겹칠 때 {심야율: 합산율}. 없으면 단순 합산.
// big: 모범·대형 요금. off = 운행하지 않음, only = 대형만 확인됨(모범은 대형 요금으로 대신함)
// check: ok = 공식 페이지나 보도로 확인, part = 일부 값 추정(note에 이유), none = 확인 못 해 서울 요금으로 대체
export const CHECKED = '2026-12-25';

const N = {
  seoul: [[22, 23, .2], [23, 2, .4], [2, 4, .2]],
  mid: [[23, 0, .2], [0, 2, .3], [2, 4, .2]],
  flat: (from, rate) => [[from, 4, rate]],
};

export const CLASSES = [
  { id: 'mid', name: '중형', desc: '일반 택시' },
  { id: 'deluxe', name: '모범', desc: '검은색 모범택시' },
  { id: 'large', name: '대형', desc: '대형 승용' },
  { id: 'van', name: '대형승합', desc: '카카오벤티 등' },
  { id: 'black', name: '고급', desc: '카카오블랙 등' },
];

const MAKKA = 'https://makka.co.kr/taxi/fare/';

export const REGIONS = [
  { id: 'seoul', name: '서울', fare: [4800, 1600, 131, 30, 100], night: N.seoul, out: .2, slow: 15.72, round: 100, since: '2023.2.1',
    src: 'https://news.seoul.go.kr/traffic/archives/1659',
    big: { fare: [7000, 3000, 151, 36, 200], night: N.flat(22, .2), out: .2, slow: 15.1, check: 'ok' } },
  { id: 'gg1', name: '경기 표준형', area: '수원·성남 등 15개 시·군', fare: [4800, 1600, 131, 30, 100], night: N.flat(23, .3), out: .2, since: '2023.7.1',
    src: 'https://gits.gg.go.kr/web/newboard/5567.do?idx=189653336&mode=view',
    big: { fare: [7000, 3000, 144, 35, 200], check: 'ok' } },
  { id: 'gg2', name: '경기 가형', area: '용인·화성 등 8개 시·군', fare: [4800, 1800, 104, 25, 100], night: N.flat(23, .3), out: .2, since: '2023.7.1',
    src: MAKKA + 'gyeonggi', big: { fare: [7000, 3000, 144, 35, 200], check: 'ok' } },
  { id: 'gg3', name: '경기 나형', area: '이천·안성 등 7개 시·군', fare: [4800, 2000, 83, 20, 100], night: N.flat(23, .3), out: .2, since: '2023.7.1',
    src: MAKKA + 'gyeonggi', big: { fare: [7000, 3000, 144, 35, 200], check: 'ok' } },
  { id: 'incheon', name: '인천', fare: [4800, 1600, 135, 33, 100], night: N.seoul, out: .3, since: '2023.7.1',
    src: 'https://www.incheon.go.kr/traffic/TR010201', note: '강화군·옹진군은 별도 요금',
    big: { fare: [7000, 3000, 151, 36, 200], night: N.flat(22, .2), out: .2, check: 'ok' } },
  { id: 'busan', name: '부산', fare: [4800, 2000, 132, 33, 100], night: N.mid, out: .3, both: { .2: .4, .3: .5 }, since: '2023.6.1',
    src: 'https://www.busan.go.kr/depart/ahtaxi03',
    big: { fare: [7500, 3000, 140, 33, 200], check: 'ok' } },
  { id: 'daegu', name: '대구', fare: [4500, 1700, 125, 31, 100], night: N.mid, out: .35, both: { .2: .4, .3: .4 }, since: '2025.2.22',
    src: MAKKA + 'daegu',
    big: { fare: [6000, 3000, 113, 26, 200], check: 'part', note: '기본요금은 2025년 인상분입니다. 거리·시간요금은 2023년 값이며 이후 변경 여부를 확인하지 못했습니다.', src: 'https://www.kyongbuk.co.kr/news/articleView.html?idxno=4032080' } },
  { id: 'gwangju', name: '광주', fare: [4800, 1700, 132, 32, 100], night: N.mid, out: .35, since: '2025.10.22',
    src: MAKKA + 'gwangju', note: '나주·담양·장성·함평 방면 시계외는 40%',
    big: { fare: [5400, 1700, 149, 36, 200], night: N.flat(23, .2), out: .2, check: 'ok', src: 'https://biz.heraldcorp.com/article/10591695' } },
  { id: 'daejeon', name: '대전', fare: [4800, 1650, 125, 29, 100], night: N.mid, out: .3, both: { .2: .5, .3: .5 }, since: '2026.11.1',
    src: MAKKA + 'daejeon', big: { fare: [6000, 3000, 111, 27, 200], check: 'ok' } },
  { id: 'ulsan', name: '울산', fare: [4500, 2000, 125, 30, 100], night: N.flat(22, .2), out: .3, since: '2025.3.10',
    src: 'https://www.ulsan.go.kr/u/traffic/contents.ulsan?mId=001003006001000000', note: '대형승합은 예약제: 15km까지 40,000원, 이후 1km당 2,000원',
    big: { off: true }, van: { fare: [40000, 15000, 100, 3600, 200], mode: 'dist' } },
  { id: 'sejong', name: '세종', fare: [4000, 1400, 97, 29, 100], night: N.flat(22, .3), out: .3, since: '2024.8.1',
    src: MAKKA + 'sejong', big: { fare: [4500, 1400, 97, 29, 100], only: true, check: 'part', note: '대형 기본요금만 확인했습니다. 거리·시간요금은 중형과 같다고 보았습니다.' } },
  { id: 'gangwon', name: '강원', fare: [4600, 2000, 131, 31, 100], night: N.mid, out: .2, since: '2024.8.5',
    src: MAKKA + 'gangwon', note: '시계외는 강릉 기준',
    big: { fare: [5700, 3000, 151, 36, 200], only: true, check: 'part', note: '대형 기본요금만 확인했습니다. 기본거리와 거리·시간요금은 서울 값입니다.', src: 'https://www.hankyung.com/article/202407167492Y' } },
  { id: 'chungbuk', name: '충북', fare: [4700, 1800, 125, 30, 100], night: N.seoul, out: .2, since: '2026.12.19',
    src: 'https://www.breaknews.com/1260262', note: '복합할증은 시·군별로 다름',
    big: { fare: [5500, 3000, 120, 35, 200], only: true, check: 'part', note: '대형 기본거리는 확인하지 못해 3km로 넣었습니다.', src: 'https://www.sportalkorea.com/news/articleView.html?idxno=2025052909553727729' } },
  { id: 'chungnam', name: '충남', fare: [4000, 1400, 110, 30, 100], night: N.flat(22, .3), out: .32, since: '2023.9.1',
    src: 'https://transport.chungnam.go.kr/guide/chargeTaxi.do', note: '천안 기준. 아산은 105m당 100원',
    big: { fare: [5500, 3000, 152, 36, 200], only: true, check: 'ok', note: '충남도 조정안 기준. 시·군별로 다를 수 있음', src: 'https://www.cctoday.co.kr/news/articleView.html?idxno=2180083' } },
  { id: 'jeonbuk', name: '전북', fare: [4300, 2000, 134, 32, 100], night: N.flat(0, .2), out: .5, since: '2023.8.1',
    src: MAKKA + 'jeonbuk', note: '전주 기준' },
  { id: 'jeonnam', name: '전남', fare: [4300, 2000, 130, 30, 100], night: N.flat(0, .2), out: .2, since: '2023.11.1',
    src: MAKKA + 'jeonnam', note: '목포 기준. 4,800원 인상 추진 중, 시행일 미확인',
    big: { fare: [6200, 2000, 103, 23, 200], check: 'part', note: '기본거리 2km는 2026년 조정안을 보고 넣은 값입니다.', src: 'https://news.ikbc.co.kr/article/view/kbc202310230036' } },
  { id: 'gyeongbuk', name: '경북', fare: [4500, 1700, 128, 30, 100], night: N.flat(23, .2), out: .2, since: '2025.12.10',
    src: MAKKA + 'gyeongbuk', note: '시계외는 안동·영천·경산 기준',
    big: { fare: [6000, 3000, 87, 26, 200], only: true, check: 'ok', note: '경산시 고시 기준', src: 'https://www.dailydgnews.com/news/article.html?no=241934' } },
  { id: 'gyeongnam', name: '경남', fare: [4600, 2000, 128, 30, 100], night: N.flat(22, .2), out: .3, since: '2026.7.1',
    src: 'https://www.gimhae.go.kr/00915/09563/09564.web', note: '김해 기준. 군 지역은 기본요금이 다름' },
  { id: 'jeju', name: '제주', fare: [4300, 2000, 126, 31, 100], night: N.flat(23, .2), out: 0, far: [20000, .2], since: '2024.7.1',
    src: 'https://jeju.go.kr/traffic/bus/taxifee.htm', note: '20km를 넘으면 20% 가산. 공식 요금표에 시계외할증 없음',
    big: { fare: [6000, 2000, 120, 29, 200], mode: 'sync', only: true, check: 'part', note: '거리요금은 보도의 120m당 200원을 넣었습니다. 제주도 요금표에는 120m당 100원으로 적혀 있습니다.' } },
];

// 앱 호출 택시는 심야·시계외 할증 대신 탄력배수를 씁니다 (서울시 공개 신고요금)
const APP = {
  van: { fare: [4000, 800, 123, 40, 100], mode: 'full', surge: [.8, 4] },
  black: { fare: [6000, 0, 71.4, 15, 100], mode: 'full', surge: [.7, 4] },
};

/** 그 지역에서 운행하지 않는 차종인지 */
export const isOff = (r, classId) => !!r.big?.off && (classId === 'deluxe' || classId === 'large');

/** 지역과 차종으로 계산에 쓸 요금 설정을 만든다. edit는 사용자가 고친 fare/out. */
export function getRate(regionId, classId, edit) {
  const r = REGIONS.find(x => x.id === regionId) ?? REGIONS[0];
  let c;
  if (classId === 'van' && r.van) {
    c = { night: [], out: 0, slow: 15, check: 'ok', src: r.src, ...r.van };
  } else if (APP[classId]) {
    const a = APP[classId];
    c = { fare: a.fare, mode: a.mode, surge: a.surge, night: [], out: 0, slow: 15, check: r.id === 'seoul' ? 'ok' : 'none' };
  } else if (classId === 'mid') {
    c = { fare: r.fare, night: r.night, out: r.out, both: r.both, far: r.far, slow: r.slow ?? 15, mode: 'sync', check: 'ok' };
  } else {
    const b = r.big?.fare ? r.big : { fare: REGIONS[0].big.fare, check: 'none' };
    c = { fare: b.fare, night: b.night ?? r.night, out: b.out ?? r.out, both: b.night ? undefined : r.both, far: r.far, slow: b.slow ?? 15, mode: b.mode ?? 'alt', src: b.src, note: b.note,
      check: b.check === 'ok' && b.only && classId === 'deluxe' ? 'part' : b.check, proxy: !!b.only && classId === 'deluxe' };
  }
  const [base, baseDist, perM, perS, step] = edit?.fare ?? c.fare;
  return { ...c, base, baseDist, perM, perS, step, out: edit?.out ?? c.out, round: r.round ?? 10, edited: !!edit };
}
