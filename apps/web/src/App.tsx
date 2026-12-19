import { useState } from "react";
import {
  BookOpen,
  Brain,
  ChartNoAxesColumnIncreasing,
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

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><Compass size={25} /></div>
          <div><strong>KIRA</strong><span>by KITAPANDU</span></div>
          <button className="close-menu" aria-label="Tutup menu" onClick={() => setMenuOpen(false)}><X /></button>
        </div>
        <div className="side-caption">RUANG BELAJARMU</div>
        <nav aria-label="Navigasi utama">
          {navigation.map(({ label, icon: Icon }) => (
            <button key={label} className={`nav-item${label === "Sapa KIRA" ? " nav-item-coach" : ""}${active === label ? " active" : ""}`} aria-current={active === label ? "page" : undefined} onClick={() => { setActive(label); setMenuOpen(false); }}>
              <Icon size={19} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-note"><Sparkles size={18} /><span>Coach KIRA siap menemanimu menemukan arah belajar.</span></div>
      </aside>

      {menuOpen && <button className="scrim" aria-label="Tutup menu" onClick={() => setMenuOpen(false)} />}

      <main className="main-area">
        <header className="topbar">
          <button className="menu-toggle" aria-label="Buka menu" onClick={() => setMenuOpen(true)}><Menu /></button>
          <span className="topbar-label">Ruang Belajar Anak</span>
          <div className="profile-chip"><span className="avatar">A</span><span>Profil Anak</span></div>
        </header>

        <section className="content">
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
