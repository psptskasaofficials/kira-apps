import { useState } from "react";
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
  { label: "Sapa KIRA", icon: Sparkles },
  { label: "Perkembangan", icon: ChartNoAxesColumnIncreasing },
  { label: "Profil", icon: UserRound },
];

export default function App() {
  const [active, setActive] = useState("Beranda");
  const [menuOpen, setMenuOpen] = useState(false);
  const [coachStarted, setCoachStarted] = useState(false);
  const [coachCheckIn, setCoachCheckIn] = useState("");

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
                <div className="coach-portrait" aria-hidden="true">
                  <div className="coach-orbit"></div>
                  <div className="coach-face"><Sparkles size={42} /></div>
                  <span className="coach-star star-a">✦</span><span className="coach-star star-b">✧</span>
                </div>
                <div className="coach-intro">
                  <span className="coach-status">RUANG COACHING KIRA</span>
                  <h2>Hai, aku KIRA.</h2>
                  <p>Aku akan menemanimu mengenali hal yang sudah kamu pahami, mencari tahu bagian yang masih terasa menantang, lalu memilih langkah kecil berikutnya.</p>
                  {!coachStarted ? (
                    <button className="coach-primary" onClick={() => setCoachStarted(true)}>Mulai sesi bersama Coach KIRA <ArrowRight size={18} /></button>
                  ) : (
                    <div className="coach-checkin">
                      <p className="coach-question">Kita mulai dari sini. Bagaimana keadaanmu hari ini?</p>
                      <div className="coach-options">
                        {[
                          ["Aku siap belajar", "Ada hal yang ingin kucoba atau kupahami."],
                          ["Ada bagian yang terasa sulit", "Aku ingin mengurai sesuatu yang belum kupahami."],
                          ["Aku ingin cerita dulu", "Ada hal yang ingin kusampaikan sebelum belajar."]
                        ].map(([label, detail]) => (
                          <button key={label} type="button" aria-pressed={coachCheckIn === label} className={coachCheckIn === label ? "coach-option selected" : "coach-option"} onClick={() => setCoachCheckIn(label)}>
                            <span>{label}</span><small>{detail}</small>
                          </button>
                        ))}
                      </div>
                      {coachCheckIn && (
                        <div className="coach-reflection" aria-live="polite">
                          <span className="coach-reflection-label"><Heart size={15} /> LANGKAH PERTAMA KITA</span>
                          <strong>{coachCheckIn === "Aku siap belajar" ? "Apa satu hal yang ingin kamu pahami atau coba hari ini?" : coachCheckIn === "Ada bagian yang terasa sulit" ? "Bagian mana yang terasa sulit? Kita bisa mengurainya satu per satu." : "Apa yang ingin kamu ceritakan? Mulailah dari bagian yang terasa nyaman."}</strong>
                          <p>Kamu tidak harus langsung punya semua jawabannya. Kita mulai dari satu hal kecil yang penting bagimu.</p>
                          <span className="coach-note"><Lightbulb size={15} /> Tidak ada jawaban yang salah. Ini ruang belajar yang aman untuk bertanya dan mencoba.</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              <div className="coach-principles">
                <div><span className="coach-mini-icon"><Heart size={18} /></span><strong>Didengarkan</strong><p>Pikiran dan perasaanmu punya tempat.</p></div>
                <div><span className="coach-mini-icon"><Compass size={18} /></span><strong>Menemukan arah</strong><p>Kita mengenali tujuan dan kebutuhanmu.</p></div>
                <div><span className="coach-mini-icon"><Sparkles size={18} /></span><strong>Melangkah bersama</strong><p>Kita pilih langkah kecil yang bisa dicoba.</p></div>
              </div>
              <button className="coach-back" onClick={() => { setActive("Beranda"); setCoachStarted(false); setCoachCheckIn(""); }}>← Kembali ke Beranda</button>
            </section>
          ) : active === "Beranda" ? (
          <>
          <div className="welcome">
            <div>
              <p className="eyebrow">HALO, SELAMAT DATANG</p>
              <h1>Setiap langkah kecil<br />membawamu lebih paham.</h1>
              <p className="welcome-copy">Belajar tidak harus terburu-buru. Kita cari tahu arah yang tepat, lalu melangkah bersama.</p>
            </div>
            <div className="welcome-art" aria-hidden="true"><div className="sun">✦</div><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="art-core"><Compass size={54} /></div></div>
          </div>

          <div className="section-heading"><div><p className="eyebrow">MULAI DARI SINI</p><h2>Apa yang ingin kamu pelajari?</h2></div></div>
          <div className="learning-grid">
            <button className="learning-card" onClick={() => setActive("Belajar")}><span className="card-icon blue"><BookOpen /></span><strong>Belajar</strong><span>Pahami konsep sedikit demi sedikit melalui kegiatan belajar.</span><span className="card-link">Jelajahi materi →</span></button>
            <button className="learning-card" onClick={() => setActive("Belajar")}><span className="card-icon yellow"><Brain /></span><strong>Latihan</strong><span>Coba strategi dan latih pemahamanmu dengan berbagai soal.</span><span className="card-link">Mulai latihan →</span></button>
            <button className="learning-card" onClick={() => setActive("Perkembangan")}><span className="card-icon lavender"><ChartNoAxesColumnIncreasing /></span><strong>Perkembangan</strong><span>Lihat hal yang sudah kamu kuasai dan yang sedang berkembang.</span><span className="card-link">Lihat perkembangan →</span></button>
          </div>

          <div className="gentle-tip"><span className="tip-star">✦</span><div><strong>Ingat, kamu boleh belajar dengan ritmemu sendiri.</strong><p>Kalau ada yang terasa sulit, kita bisa mencoba cara lain bersama.</p></div></div>
          <footer>KIRA by KITAPANDU <span>•</span> Belajar dengan tahu arahnya.</footer>
          </>
          ) : (
            <section className="section-placeholder">
              <div className="placeholder-icon">{active === "Belajar" ? <BookOpen /> : active === "Perkembangan" ? <ChartNoAxesColumnIncreasing /> : <UserRound />}</div>
              <p className="eyebrow">RUANG BELAJARMU</p>
              <h1>{active}</h1>
              <p>Bagian ini akan menjadi ruang khusus untuk {active.toLowerCase()}. Kita kembangkan setelah alur Sapa KIRA selesai ditinjau.</p>
              <button className="coach-back" onClick={() => setActive("Beranda")}>← Kembali ke Beranda</button>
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
