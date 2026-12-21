import { useState } from "react";
import ResponsePlayground from "./ResponsePlayground";
import LearningSession from "./LearningSession";
import ProgressSummary from "./ProgressSummary";
import KiraAvatar from "./KiraAvatar";
import {
  BookOpen,
  Brain,
  ChartNoAxesColumnIncreasing,
  ArrowRight,
  Heart,
  Lightbulb,
  Compass,
  House,
  Menu,
  MessageCircle,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";

const navigation = [
  { label: "Beranda", icon: House },
  { label: "Belajar", icon: BookOpen },
  { label: "Latihan", icon: Brain },
  { label: "Sapa KIRA", icon: Sparkles },
  { label: "Perkembangan", icon: ChartNoAxesColumnIncreasing },
  { label: "Profil", icon: UserRound },
];

export default function App() {
  const [active, setActive] = useState("Beranda");
  const [menuOpen, setMenuOpen] = useState(false);
  const [coachStarted, setCoachStarted] = useState(false);
  const [coachCheckIn, setCoachCheckIn] = useState("");
  const [coachStep, setCoachStep] = useState(0);
  const [coachAnswer, setCoachAnswer] = useState("");
  const [coachNextStep, setCoachNextStep] = useState("");

  if (new URLSearchParams(window.location.search).get("playground") === "1") {
    return <ResponsePlayground />;
  }

  return (
    <div className="app-shell">

      <main className="main-area">
        <header className="topbar">
          <a className="brand topbar-brand" href="#" aria-label="KIRA Beranda" onClick={(event) => { event.preventDefault(); setActive("Beranda"); setMenuOpen(false); }}>
            <span className="brand-mark"><Compass size={24} /></span>
            <span className="brand-wordmark"><strong>KIRA</strong><span>by KITAPANDU</span></span>
          </a>
          <nav className="top-navigation" aria-label="Navigasi utama">
            {navigation.map(({ label, icon: Icon }) => (
              <button key={label} className={`top-nav-item${label === "Sapa KIRA" ? " top-nav-coach" : ""}${active === label ? " active" : ""}`} aria-current={active === label ? "page" : undefined} onClick={() => { setActive(label); setMenuOpen(false); }}>
                <Icon size={17} /><span>{label}</span>
              </button>
            ))}
          </nav>
          <div className="topbar-actions">
            <div className="profile-chip"><span className="avatar">A</span><span>Profil Anak</span></div>
            <button className="menu-toggle" aria-label={menuOpen ? "Tutup menu" : "Buka menu"} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X /> : <Menu />}</button>
          </div>
          {menuOpen && (
            <nav className="top-navigation-dropdown" aria-label="Navigasi utama ringkas">
              {navigation.map(({ label, icon: Icon }) => (
                <button key={label} className={`top-nav-item${label === "Sapa KIRA" ? " top-nav-coach" : ""}${active === label ? " active" : ""}`} aria-current={active === label ? "page" : undefined} onClick={() => { setActive(label); setMenuOpen(false); }}>
                  <Icon size={18} /><span>{label}</span>
                </button>
              ))}
            </nav>
          )}
        </header>

        <section className="content">
          {active === "Sapa KIRA" ? (
            <section className="coach-page" aria-labelledby="coach-title">
              <div className="coach-heading">
                <div className="coach-kicker"><Sparkles size={16} /> RUANG BERTEMU COACH</div>
                <h1 id="coach-title">Sapa KIRA, yuk!</h1>
                <p>Tempat untuk mengenali keadaanmu, memahami apa yang kamu butuhkan, lalu menentukan satu langkah belajar yang terasa mungkin.</p>
              </div>
              <div className="coach-stage">
                <div className="coach-portrait">
                  <div className="coach-orbit" aria-hidden="true"></div>
                  <KiraAvatar
                    expression={!coachStarted ? "refleksi" : coachStep === 0 ? "mendengarkan" : coachStep === 1 ? "berpikir" : coachStep === 2 ? "ide" : "mengerti"}
                    alt="KIRA menemani percakapan coaching"
                    className="coach-kira-avatar"
                  />
                  <span className="coach-star star-a" aria-hidden="true">✦</span><span className="coach-star star-b" aria-hidden="true">✧</span>
                </div>
                <div className="coach-intro">
                  <span className="coach-status">RUANG COACHING KIRA</span>
                  <h2>Hai, aku KIRA.</h2>
                  <p>Aku akan menemanimu mengenali hal yang sudah kamu pahami, mencari tahu bagian yang masih terasa menantang, lalu memilih langkah kecil berikutnya.</p>
                  {!coachStarted ? (
                    <button className="coach-primary" onClick={() => setCoachStarted(true)}>Mulai percakapan <ArrowRight size={18} /></button>
                  ) : (
                    <div className="coach-checkin">
                      {coachStep < 3 && (
                        <div className="coach-step-indicator" aria-label={`Langkah ${coachStep + 1} dari 3`}>
                          <span className={coachStep >= 0 ? "done" : ""}>1</span><i />
                          <span className={coachStep >= 1 ? "done" : ""}>2</span><i />
                          <span className={coachStep >= 2 ? "done" : ""}>3</span>
                          <small>Langkah {coachStep + 1} dari 3</small>
                        </div>
                      )}
                      {coachStep === 0 && (
                        <>
                          <p className="coach-question">Kita mulai dari sini. Bagaimana keadaanmu hari ini?</p>
                          <div className="coach-options">
                            {[
                              ["Aku siap belajar", "Ada hal yang ingin kucoba atau kupahami."],
                              ["Ada bagian yang terasa sulit", "Aku ingin mengurai sesuatu yang belum kupahami."],
                              ["Aku ingin cerita dulu", "Ada hal tentang pengalaman belajarku yang ingin kusampaikan."]
                            ].map(([label, detail]) => (
                              <button key={label} type="button" aria-pressed={coachCheckIn === label} className={coachCheckIn === label ? "coach-option selected" : "coach-option"} onClick={() => setCoachCheckIn(label)}>
                                <span>{label}</span><small>{detail}</small>
                              </button>
                            ))}
                          </div>
                          {coachCheckIn && <button className="coach-primary coach-step-button" onClick={() => setCoachStep(1)}>Lanjutkan <ArrowRight size={18} /></button>}
                        </>
                      )}
                      {coachStep === 1 && (
                        <div className="coach-reflection">
                          <span className="coach-reflection-label"><Heart size={15} /> KITA KENALI BERSAMA</span>
                          <strong>{coachCheckIn === "Aku siap belajar" ? "Apa satu hal yang ingin kamu pahami atau coba hari ini?" : coachCheckIn === "Ada bagian yang terasa sulit" ? "Bagian pelajaran mana yang terasa sulit bagimu?" : "Apa yang ingin kamu ceritakan tentang pengalaman belajarmu hari ini?"}</strong>
                          <p>Tulis secukupnya. Kita fokus pada pengalaman belajarmu, tidak perlu membagikan informasi pribadi.</p>
                          <textarea className="coach-answer" value={coachAnswer} onChange={(event) => setCoachAnswer(event.target.value)} rows={3} placeholder="Ceritakan dengan kata-katamu sendiri..." aria-label="Ceritakan pengalaman belajarmu" />
                          <div className="coach-step-actions">
                            <button className="coach-secondary" onClick={() => setCoachStep(0)}>Kembali</button>
                            <button className="coach-primary" onClick={() => setCoachStep(2)}>Lanjutkan <ArrowRight size={18} /></button>
                          </div>
                        </div>
                      )}
                      {coachStep === 2 && (
                        <div className="coach-reflection">
                          <span className="coach-reflection-label"><Sparkles size={15} /> TENTUKAN LANGKAH KECIL</span>
                          <strong>Langkah apa yang ingin kamu coba lebih dulu?</strong>
                          <p>Pilih satu langkah yang terasa paling mungkin dilakukan sekarang.</p>
                          <div className="coach-options coach-next-options">
                            {[
                              "Memahami konsep dengan contoh sederhana",
                              "Mencoba satu soal atau latihan singkat",
                              "Mengulang bagian yang belum kupahami"
                            ].map((option) => (
                              <button key={option} type="button" aria-pressed={coachNextStep === option} className={coachNextStep === option ? "coach-option selected" : "coach-option"} onClick={() => setCoachNextStep(option)}>
                                <span>{option}</span>
                              </button>
                            ))}
                          </div>
                          {coachNextStep && (
                            <div className="coach-completion" aria-live="polite">
                              <strong>Baik, kita mulai dari langkah ini:</strong>
                              <p>{coachNextStep}</p>
                              <span>Kamu boleh mengubah pilihanmu kapan saja. Satu langkah kecil sudah cukup untuk memulai.</span>
                            </div>
                          )}
                          <div className="coach-step-actions">
                            <button className="coach-secondary" onClick={() => setCoachStep(1)}>Kembali</button>
                            <button className="coach-primary" disabled={!coachNextStep} onClick={() => setCoachStep(3)}>Simpan langkahku</button>
                          </div>
                        </div>
                      )}
                      {coachStep === 3 && (
                        <div className="coach-reflection coach-session-summary" aria-live="polite">
                          <span className="coach-reflection-label"><Sparkles size={15} /> RANGKUMAN SESIMU</span>
                          <strong>Kamu sudah menentukan arah untuk langkah belajar berikutnya.</strong>
                          <div className="coach-summary-item">
                            <small>KEADAAN AWAL</small>
                            <p>{coachCheckIn}</p>
                          </div>
                          {coachAnswer.trim() && (
                            <div className="coach-summary-item">
                              <small>HAL YANG INGIN KAMU BAHAS</small>
                              <p>{coachAnswer}</p>
                            </div>
                          )}
                          <div className="coach-summary-item">
                            <small>LANGKAH YANG KAMU PILIH</small>
                            <p>{coachNextStep}</p>
                          </div>
                          <p>Ini adalah rencana awalmu. Kamu bisa menyesuaikannya saat mulai belajar.</p>
                          <button className="coach-primary" onClick={() => { setCoachStarted(false); setCoachStep(0); setCoachCheckIn(""); setCoachAnswer(""); setCoachNextStep(""); }}>Mulai sesi baru</button>
                        </div>
                      )}
                      <span className="coach-note"><Lightbulb size={15} /> Tidak ada jawaban yang salah. Kita mulai dari hal kecil yang terasa nyaman bagimu.</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="coach-principles">
                <div><span className="coach-mini-icon"><Heart size={18} /></span><strong>Didengarkan</strong><p>Pikiran dan perasaanmu punya tempat.</p></div>
                <div><span className="coach-mini-icon"><Compass size={18} /></span><strong>Menemukan arah</strong><p>Kita mengenali tujuan dan kebutuhanmu.</p></div>
                <div><span className="coach-mini-icon"><Sparkles size={18} /></span><strong>Melangkah bersama</strong><p>Kita pilih langkah kecil yang bisa dicoba.</p></div>
              </div>
              <button className="coach-back" onClick={() => { setActive("Beranda"); setCoachStarted(false); setCoachCheckIn(""); setCoachStep(0); setCoachAnswer(""); setCoachNextStep(""); }}>Ã¢â€ Â Kembali ke Beranda</button>
            </section>
          ) : active === "Beranda" ? (
          <>
          <div className="welcome-shell">
            <KiraAvatar fullBody="utama" alt="KIRA berdiri di samping area sambutan" className="welcome-fullbody-avatar" />
            <div className="welcome">
              <div className="welcome-copy-block">
                <p className="eyebrow">HALO, SELAMAT DATANG</p>
                <h1>Setiap langkah kecil<br />membawamu lebih paham.</h1>
                <p className="welcome-copy">Belajar tidak harus terburu-buru. Kita cari tahu arah yang tepat, lalu melangkah bersama.</p>
              </div>
              <div className="welcome-art">
                <div className="welcome-orbit" aria-hidden="true" />
                <KiraAvatar expression="mengerti" alt="KIRA dengan ekspresi mengerti dan wink" className="welcome-kira-avatar" />
              </div>
            </div>
          </div>

          <div className="section-heading"><div><p className="eyebrow">MULAI DARI SINI</p><h2>Apa yang ingin kamu pelajari?</h2></div></div>
          <div className="learning-grid">
            <button className="learning-card" onClick={() => setActive("Belajar")}><span className="card-icon blue"><BookOpen /></span><strong>Belajar</strong><span>Pahami konsep sedikit demi sedikit melalui kegiatan belajar.</span><span className="card-link">Jelajahi materi Ã¢â€ â€™</span></button>
            <button className="learning-card" onClick={() => setActive("Latihan")}><span className="card-icon yellow"><Brain /></span><strong>Latihan</strong><span>Coba strategi dan latih pemahamanmu dengan berbagai soal.</span><span className="card-link">Mulai latihan Ã¢â€ â€™</span></button>
            <button className="learning-card" onClick={() => setActive("Perkembangan")}><span className="card-icon lavender"><ChartNoAxesColumnIncreasing /></span><strong>Perkembangan</strong><span>Lihat hal yang sudah kamu kuasai dan yang sedang berkembang.</span><span className="card-link">Lihat perkembangan Ã¢â€ â€™</span></button>
          </div>

          <div className="gentle-tip"><span className="tip-star">Ã¢Å“Â¦</span><div><strong>Ingat, kamu boleh belajar dengan ritmemu sendiri.</strong><p>Kalau ada yang terasa sulit, kita bisa mencoba cara lain bersama.</p></div></div>
          <footer>KIRA by KITAPANDU <span>Ã¢â‚¬Â¢</span> Belajar dengan tahu arahnya.</footer>
          </>
          ) : active === "Belajar" ? (
            <LearningSession key="learn" mode="learn" />
          ) : active === "Latihan" ? (
            <LearningSession key="practice" mode="practice" />
          ) : active === "Perkembangan" ? (
            <ProgressSummary />
          ) : (
            <section className="section-placeholder">
              <div className="placeholder-icon">{active === "Perkembangan" ? <ChartNoAxesColumnIncreasing /> : <UserRound />}</div>
              <p className="eyebrow">RUANG BELAJARMU</p>
              <h1>{active}</h1>
              <p>Bagian ini akan menjadi ruang khusus untuk {active.toLowerCase()}. Kita kembangkan setelah alur Sapa KIRA selesai ditinjau.</p>
              <button className="coach-back" onClick={() => setActive("Beranda")}>â† Kembali ke Beranda</button>
            </section>
          )}
        </section>
      </main>

      <nav className="bottom-nav" aria-label="Navigasi bawah">
        {navigation.map(({ label, icon: Icon }) => (
          <button key={label} className={`bottom-nav-item${label === "Sapa KIRA" ? " bottom-nav-coach" : ""}${active === label ? " active" : ""}`} aria-current={active === label ? "page" : undefined} onClick={() => setActive(label)}>
            <Icon size={20} strokeWidth={active === label ? 2.5 : 2} />
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}



