// Frozen blind-for-model benchmark: authored after the Phase 3.2.5 classifier was fixed.
// Never reuse these cases or labels as prompt examples or tuning data.
export const blindCorpus=`
product|water-quality|equivalent|es|Medidor digital de pH para acuarios con calibración automática|de|Digitales pH-Messgerät für Aquarien mit automatischer Kalibrierung
item|workshop|related|en|Washable microfiber polishing pad|fr|Disque de feutre pour polir une surface
service|events|distinct|ar|بث مباشر للحفل فقط، دون تسجيل|he|הקלטת הווידאו של האירוע בלבד, ללא שידור חי
product|navigation|insufficient_evidence|zh|我想买个导航设备|ja|海図が使える船舶用GPSプロッター
service|printing|equivalent|ko|점자 문서의 양면 인쇄 서비스|fr|Service d’impression de documents braille en recto verso
product|power|related|de|Benzin-Notstromaggregat für Stromausfälle|es|Estación de energía portátil con batería para cortes de luz
item|fixtures|distinct|ja|直径8ミリの穴専用の木ダボ|en|Wooden dowel for exactly a 10 mm hole only
service|events|insufficient_evidence|he|עזרה בהפקת אירוע קטן|ar|فني لتشغيل أجهزة الإضاءة على المسرح
item|restaurant|equivalent|en|Single-use paper liner for a noodle takeout bowl|zh|外卖面碗用一次性纸内衬
service|design|related|es|Diseño de una marca gráfica desde cero|ko|기존 로고를 벡터 파일로 변환하는 서비스
product|solar|distinct|fr|Panneau étanche compatible uniquement avec le régulateur QP-110|de|Wasserdichtes Solarmodul ausschließlich für den Regler QP-220
item|stationery|insufficient_evidence|ja|書類をまとめる物がほしい|en|Acid-free expanding file with twelve pockets
product|clocks|equivalent|ar|منبه يهز الوسادة بلا صوت|he|שעון מעורר שמרטיט את הכרית ללא קול
item|tableware|related|zh|家宴用竹制餐盘|en|Enamel serving platters for a home dinner
service|access|distinct|ko|수어로만 진행하는 실시간 영상 중계|ja|手話なしで字幕のみを追加するライブ配信サービス
product|mineral|insufficient_evidence|es|Necesito un sensor para medir rocas|de|Tragbares Röntgenfluoreszenzgerät zur Bestimmung von Metallen im Gestein
item|museum|equivalent|fr|Pochettes archivistiques sans acide pour diapositives|ja|スライド保存用の無酸性アーカイブスリーブ
service|reading|related|he|קריינות מוקלטת לקריאת ספר|ar|خدمة تلخيص كتاب بصيغة صوتية
product|metalwork|distinct|zh|焊机必须使用单相电，不要三相电|en|Welder requiring three-phase power, no single phase
service|roofing|insufficient_evidence|de|Hilfe rund ums Dach gesucht|ko|빗물받이 막힘을 제거하는 방문 청소 서비스
item|spices|equivalent|es|Semillas de cilantro enteras, sin moler|ar|بذور كزبرة كاملة غير مطحونة
product|optics|related|en|Desktop magnifier for inspecting stamps|fr|Loupe de poche pour examiner des timbres
item|optics|distinct|he|עדשת סינון שמיועדת רק לחסימת אור אדום|ja|青色光だけを遮断するフィルター
service|survey|insufficient_evidence|zh|需要测量一下土地|es|Levantamiento topográfico con cotas para diseñar un drenaje
product|capacity|equivalent|de|Rollbarer Wassertank mit 0,5 l Fassungsvermögen|en|Wheeled water container with a 500 mL capacity
service|lessons|related|fr|Cours collectif de poterie pour adultes|ko|성인 대상 온라인 도예 입문 수업
item|pharmacy|distinct|ar|عبوة تغليف خالية تمامًا من المطاط|he|אריזת גומי בלבד לדוגמיות
item|paper|insufficient_evidence|ja|包装できる紙を探しています|zh|耐油且适合直接接触食物的包装纸
service|pets|equivalent|ko|고양이 장모 엉킴 제거 방문 서비스|es|Servicio a domicilio para desenredar el pelo largo de un gato
product|sports|related|he|מכונת אימון חתירה לבית|ar|جهاز دراجة ثابتة للتمرين المنزلي
item|hardware|distinct|en|Fastener needed: left-hand thread only|de|Befestiger ausschließlich mit Rechtsgewinde
product|cleaning|insufficient_evidence|fr|Je cherche de quoi aspirer dans un atelier|ja|木工機械に接続できる集じん装置
product|growing|equivalent|zh|带定时器的室内植物生长灯|ko|타이머가 있는 실내 식물 재배등
item|archiving|related|ja|写真を貼る台紙付きアルバム|es|Caja de archivo para guardar fotos impresas
service|deliveries|distinct|de|Lieferung ausschließlich vor Sonnenaufgang|fr|Livraison impérativement après le coucher du soleil
item|agriculture|insufficient_evidence|ar|أبحث عن بذور تناسب المنطقة|he|זרעי חסה שמתאימים לגידול חורפי בחממה
product|office|equivalent|en|Silent mouse with a left-handed shape|fr|Souris silencieuse de forme ergonomique pour gaucher
service|planting|related|es|Plantación profesional de árboles frutales|zh|上门指导自己栽种果树
product|measuring|distinct|ko|50 kg까지만 계량하는 저울만 필요|en|Scale with exactly a 200 kg maximum rating only
item|hobbies|insufficient_evidence|de|Ersatzteil für meinen Modellbausatz gesucht|ja|模型列車の連結器用の交換ばね
service|audio|equivalent|he|המרה של קלטות שמע לקובצי WAV|ar|تحويل أشرطة الكاسيت الصوتية إلى ملفات WAV
item|construction|related|en|Precut sheet of sound-absorbing felt|ko|흡음 처리를 위한 재단된 코르크 패널
product|baking|distinct|es|Horno que funcione únicamente con gas|fr|Four prévu pour un branchement électrique uniquement
service|hiring|insufficient_evidence|zh|找人帮忙看看招聘|de|Prüfung von Arbeitsverträgen durch eine Fachanwältin
item|parts|equivalent|ja|耐熱性のある交換用シリコンパッキン|en|Heat-resistant silicone replacement gasket
service|cooling-repair|related|ar|صيانة دورية لمكيف الهواء المنزلي|he|בדיקה חד-פעמית לאיתור תקלה במיזוג הביתי
product|woodwork|distinct|fr|Scie prévue exclusivement pour une lame QT-30|es|Sierra que solo admite hojas QT-45
item|games|insufficient_evidence|ko|아이들이 함께 놀 수 있는 물건|zh|适合四名儿童的磁性棋盘套装
item|garden|equivalent|de|Biologisch abbaubare Töpfe für Setzlinge|ja|苗を育てる生分解性のポット
product|transport|related|es|Carretilla manual de dos ruedas para cajas|en|Four-wheel platform trolley for moving boxes
service|pool|distinct|he|מילוי בריכה במים מתוקים בלבד|ar|خدمة تعبئة المسبح بماء مالح فقط
product|vision|insufficient_evidence|fr|Besoin d’un écran pour voir les détails|ko|색 보정 기능이 있는 고해상도 사진 편집 모니터
service|teaching|equivalent|zh|提供一对一的成人书法课程|ja|大人向けのマンツーマン書道レッスン
item|storage|related|de|Hängesystem zur Aufbewahrung von Fahrrädern|es|Soporte de suelo para guardar bicicletas en casa
item|packaging|distinct|en|Envelope with adhesive, peel-and-stick closure required|ko|접착제가 전혀 없는 끈 묶음 봉투만 필요
product|aquatics|insufficient_evidence|ar|جهاز للحفاظ على الماء نظيفًا|he|מסנן חיצוני לאקווריום מים מתוקים בנפח 200 ליטר
`;
