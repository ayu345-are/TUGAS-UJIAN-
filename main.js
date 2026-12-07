/* ==========================================
   1. IMPORT FIREBASE DAN FIRESTORE
========================================== */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  deleteDoc,
  updateDoc,
  onSnapshot,
  getDocs,
  getDoc,
  runTransaction
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import QRCode from "https://esm.sh/qrcode@1.5.3";

/* ==========================================
   2. FIREBASE 1 (CRUD MENU & LAPORAN)
========================================== */
const firebaseConfigMenu = {
  apiKey: "AIzaSyAJvKS1TM2nO_hmCOKaCbcJItgabjFwH3Y",
  authDomain: "rpl2026-bac5f.firebaseapp.com",
  projectId: "rpl2026-bac5f",
  storageBucket: "rpl2026-bac5f.firebasestorage.app",
  messagingSenderId: "13231433106",
  appId: "1:13231433106:web:5e4b25fd2395c9994c0d4b"
};

/* ==========================================
   3. FIREBASE 2 (TRANSAKSI QR)
========================================== */
const firebaseConfigKasir = {
  apiKey: "AIzaSyA6I1Tvw61wzc6-2MVmcWXfZ17IwDYj7u4",
  authDomain: "rpl25-b6db4.firebaseapp.com",
  projectId: "rpl25-b6db4",
  storageBucket: "rpl25-b6db4.firebasestorage.app",
  messagingSenderId: "643920833293",
  appId: "1:643920833293:web:f5ac7fdc746e4e410d5e44"
};

/* ==========================================
   4. INISIALISASI FIREBASE
========================================== */
const appMenu = initializeApp(firebaseConfigMenu, "appMenu");
const dbMenu = getFirestore(appMenu);

const appKasir = initializeApp(firebaseConfigKasir, "appKasir");
const dbKasir = getFirestore(appKasir);

/* ==========================================
   5. VARIABEL APLIKASI
========================================== */
let totalHarga = 0;
let totalModalTrx = 0;
let saldoKasir = 0;
let trxIdSekarang = "";
let unsubscribeListener = null;
let suaraDiaktifkan = false;
let gambarBase64Sementara = "";
let keranjangBelanja = [];
let cacheTransaksi = [];
let transaksiDiproses = new Set();
let transaksiSedangDibuat = false;
let dataStrukTerakhir = null;

/* ==========================================
   6. FITUR SUARA KASIR
========================================== */
function aktifkanSuara() {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.resume();
  suaraDiaktifkan = true;
}

function suaraKasir(teks) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const ucapan = new SpeechSynthesisUtterance(teks);
  const daftarSuara = window.speechSynthesis.getVoices();
  const suaraIndonesia = daftarSuara.find(voice => voice.lang.toLowerCase().startsWith("id"));
  if (suaraIndonesia) ucapan.voice = suaraIndonesia;
  ucapan.lang = "id-ID";
  ucapan.rate = 0.75;
  ucapan.pitch = 1;
  ucapan.volume = 1;
  window.speechSynthesis.speak(ucapan);
}

function ubahIdMenjadiSuara(id) {
  return id.replace("TRX-", "T R X ").split("").join(" ").trim();
}

/* ==========================================
   7. MEMUAT SALDO
========================================== */
async function muatSaldoKasir() {
  try {
    const refSaldo = doc(dbMenu, "pengaturan", "saldo_kasir");
    const docSnap = await getDoc(refSaldo);
    if (docSnap.exists()) {
      saldoKasir = Number(docSnap.data().jumlah || 0);
    } else {
      await setDoc(refSaldo, { jumlah: 0 });
      saldoKasir = 0;
    }
    document.getElementById("saldo-kasir").innerText = `Rp. ${saldoKasir.toLocaleString("id-ID")}`;
    document.getElementById("total-pemasukan").innerText = `Rp. ${saldoKasir.toLocaleString("id-ID")}`;
  } catch (error) {
    console.error("Gagal memuat saldo:", error);
  }
}

/* ==========================================
   8. MENYIMPAN TRANSAKSI & STOK (RUN TRANSACTION)
========================================== */
async function simpanPendapatanFirebase1(total, modal, idTransaksi, daftarItem) {
  const refTrx = doc(dbMenu, "transaksi", idTransaksi);
  const refSaldo = doc(dbMenu, "pengaturan", "saldo_kasir");

  const hasil = await runTransaction(dbMenu, async transaction => {
    const trxSnap = await transaction.get(refTrx);
    if (trxSnap.exists()) return false;

    const saldoSnap = await transaction.get(refSaldo);
    const saldoLama = saldoSnap.exists() ? Number(saldoSnap.data().jumlah || 0) : 0;

    const jumlahMenu = {};
    daftarItem.forEach(item => {
      jumlahMenu[item.id] = (jumlahMenu[item.id] || 0) + 1;
    });

    const daftarRefMenu = {};
    for (const idMenu of Object.keys(jumlahMenu)) {
      const refMenu = doc(dbMenu, "menu", idMenu);
      const menuSnap = await transaction.get(refMenu);
      if (menuSnap.exists()) {
        daftarRefMenu[idMenu] = { ref: refMenu, data: menuSnap.data() };
      }
    }

    transaction.set(refTrx, {
      idTransaksi,
      total: Number(total),
      modal: Number(modal),
      status: "terbayar",
      waktuBuat: Date.now(),
      items: daftarItem
    });

    transaction.set(refSaldo, {
      jumlah: saldoLama + Number(total)
    });

    for (const idMenu of Object.keys(jumlahMenu)) {
      const menu = daftarRefMenu[idMenu];
      if (!menu) continue;
      const stokLama = Number(menu.data.stok || 0);
      const stokBaru = Math.max(0, stokLama - jumlahMenu[idMenu]);
      transaction.update(menu.ref, { stok: stokBaru });
    }

    return true;
  });

  return hasil;
}

/* ==========================================
   9. NOTIFIKASI PEMBAYARAN BERHASIL
========================================== */
async function notifikasiPembayaran(total, modal, idTransaksi, daftarItem) {
  if (transaksiDiproses.has(idTransaksi)) return;
  transaksiDiproses.add(idTransaksi);

  const lama = document.getElementById("notifikasi-kasir");
  if (lama) lama.remove();

  const notifikasi = document.createElement("div");
  notifikasi.id = "notifikasi-kasir";
  notifikasi.innerHTML = `
    <div style="font-size:45px;">✅</div>
    <h3 style="margin:5px 0;color:#155724;">PEMBAYARAN BERHASIL!</h3>
    <p style="margin:2px 0;font-size:13px;">Saldo Masuk:</p>
    <h2 style="margin:5px 0;color:#0b6623;">Rp. ${Number(total).toLocaleString("id-ID")}</h2>
    <p style="margin:2px 0;font-size:12px;">ID: <b>${idTransaksi}</b></p>
    <p style="margin-top:5px;font-size:12px;">Status: <b>LUNAS</b></p>
  `;
  notifikasi.style.cssText = `
    position:fixed; top:20px; left:5%; width:90%; box-sizing:border-box;
    background:#d4edda; color:#155724; padding:20px; border-radius:20px;
    text-align:center; z-index:99999; box-shadow:0 8px 25px rgba(0,0,0,0.25);
    font-family:Arial,sans-serif; border:2px solid #c3e6cb;
  `;
  document.body.appendChild(notifikasi);

  try {
    const berhasil = await simpanPendapatanFirebase1(total, modal, idTransaksi, daftarItem);
    await muatSaldoKasir();

    if (berhasil) {
      tampilkanStruk(idTransaksi, total, daftarItem);
    }

    if (berhasil && suaraDiaktifkan) {
      const nominalSuara = Number(total).toLocaleString("id-ID");
      const idSuara = ubahIdMenjadiSuara(idTransaksi);
      suaraKasir(`Pembayaran berhasil. Uang masuk sebesar ${nominalSuara} rupiah. ID transaksi ${idSuara}. Terima kasih.`);
    }

    if (berhasil && trxIdSekarang === idTransaksi) {
      resetKeranjang();
    }

    setTimeout(() => { notifikasi.remove(); }, 6000);
  } catch (error) {
    console.error("Gagal menyimpan pendapatan:", error);
    transaksiDiproses.delete(idTransaksi);
    alert("Pembayaran terdeteksi, tetapi penyimpanan pendapatan gagal.");
  }
}

/* ==========================================
   10. DASHBOARD LAPORAN & FILTER
========================================== */
window.bukaDashboard = async function() {
  document.getElementById("modal-dashboard").classList.remove("hidden");
  document.getElementById("filter-laporan").value = "semua";
  document.getElementById("wrapper-input-tanggal").classList.add("hidden");

  const tbody = document.getElementById("tabel-riwayat-body");
  tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:15px;">Memuat data...</td></tr>`;

  try {
    const snapshot = await getDocs(collection(dbMenu, "transaksi"));
    cacheTransaksi = [];
    snapshot.forEach(docSnap => {
      cacheTransaksi.push({ id: docSnap.id, ...docSnap.data() });
    });
    filterDataLaporan();
  } catch (error) {
    console.error("Gagal mengambil laporan:", error);
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;color:red;">Gagal memuat data.</td></tr>`;
  }
};

window.gantiFilterLaporan = function() {
  const filterVal = document.getElementById("filter-laporan").value;
  const wrapperTanggal = document.getElementById("wrapper-input-tanggal");

  if (filterVal === "tanggal") {
    wrapperTanggal.classList.remove("hidden");
    if (!document.getElementById("input-filter-tanggal").value) {
      const sekarang = new Date();
      const tahun = sekarang.getFullYear();
      const bulan = String(sekarang.getMonth() + 1).padStart(2, "0");
      const hari = String(sekarang.getDate()).padStart(2, "0");
      document.getElementById("input-filter-tanggal").value = `${tahun}-${bulan}-${hari}`;
    }
  } else {
    wrapperTanggal.classList.add("hidden");
  }
  filterDataLaporan();
};

window.filterDataLaporan = function() {
  const filterVal = document.getElementById("filter-laporan").value;
  const tanggalInput = document.getElementById("input-filter-tanggal").value;
  const sekarang = new Date();

  const dataFiltered = cacheTransaksi.filter(item => {
    if (item.status !== "terbayar" || !item.waktuBuat) return false;
    const waktuTrx = new Date(item.waktuBuat);

    if (filterVal === "hari") {
      return waktuTrx.toDateString() === sekarang.toDateString();
    }
    if (filterVal === "minggu") {
      const selisihHari = (sekarang - waktuTrx) / (1000 * 60 * 60 * 24);
      return selisihHari <= 7 && selisihHari >= 0;
    }
    if (filterVal === "bulan") {
      return waktuTrx.getMonth() === sekarang.getMonth() && waktuTrx.getFullYear() === sekarang.getFullYear();
    }
    if (filterVal === "tanggal" && tanggalInput) {
      const tahun = waktuTrx.getFullYear();
      const bulan = String(waktuTrx.getMonth() + 1).padStart(2, "0");
      const hari = String(waktuTrx.getDate()).padStart(2, "0");
      return `${tahun}-${bulan}-${hari}` === tanggalInput;
    }
    return true;
  });

  renderTabelLaporan(dataFiltered);
};

function renderTabelLaporan(dataList) {
  const tbody = document.getElementById("tabel-riwayat-body");
  tbody.innerHTML = "";

  let totalPendapatanLunas = 0;
  let totalModalLunas = 0;
  let jumlahTrxSukses = 0;
  let totalPorsiTerjual = 0;

  if (dataList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center;padding:15px;">Tidak ada transaksi ditemukan.</td></tr>`;
    document.getElementById("dash-total-pendapatan").innerText = "Rp. 0";
    document.getElementById("dash-total-modal").innerText = "Rp. 0";
    document.getElementById("dash-keuntungan-bersih").innerText = "Rp. 0";
    document.getElementById("dash-keuntungan-porsi").innerText = "Rp. 0";
    document.getElementById("dash-margin-keuntungan").innerText = "0%";
    return;
  }

  dataList.forEach(data => {
    const idTrx = data.id;
    const total = Number(data.total || 0);
    const modal = Number(data.modal || 0);
    const waktu = data.waktuBuat ? new Date(data.waktuBuat).toLocaleString("id-ID") : "-";

    totalPendapatanLunas += total;
    totalModalLunas += modal;
    jumlahTrxSukses++;
    if (data.items && Array.isArray(data.items)) {
      totalPorsiTerjual += data.items.length;
    } else {
      totalPorsiTerjual += Math.max(1, Math.round(total / 10000));
    }

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td style="padding:8px;border-bottom:1px solid #e8edef;"><b>${escapeHTML(idTrx)}</b></td>
      <td style="padding:8px;border-bottom:1px solid #e8edef;">Rp ${total.toLocaleString("id-ID")}</td>
      <td style="padding:8px;border-bottom:1px solid #e8edef;">
        <span style="padding:2px 6px;border-radius:5px;font-size:9px;font-weight:bold;background:#e1f8eb;color:#087747;">LUNAS</span>
      </td>
      <td style="padding:8px;border-bottom:1px solid #e8edef;color:#666;font-size:10px;">${waktu}</td>
    `;

    // Klik baris riwayat untuk memunculkan struk transaksi
    tr.addEventListener("click", () => {
      tampilkanStruk(idTrx, total, data.items || []);
    });

    tbody.appendChild(tr);
  });

  const keuntunganBersih = totalPendapatanLunas - totalModalLunas;
  const keuntunganPerPorsi = totalPorsiTerjual > 0 ? Math.round(keuntunganBersih / totalPorsiTerjual) : 0;
  const marginKeuntungan = totalPendapatanLunas > 0 ? ((keuntunganBersih / totalPendapatanLunas) * 100).toFixed(1) : 0;

  document.getElementById("dash-total-pendapatan").innerText = `Rp. ${totalPendapatanLunas.toLocaleString("id-ID")}`;
  document.getElementById("dash-total-modal").innerText = `Rp. ${totalModalLunas.toLocaleString("id-ID")}`;
  document.getElementById("dash-keuntungan-bersih").innerText = `Rp. ${keuntunganBersih.toLocaleString("id-ID")}`;
  document.getElementById("dash-keuntungan-porsi").innerText = `Rp. ${keuntunganPerPorsi.toLocaleString("id-ID")}`;
  document.getElementById("dash-margin-keuntungan").innerText = `${marginKeuntungan}%`;
  document.getElementById("dash-total-transaksi").innerText = jumlahTrxSukses;
}

window.kosongkanPendapatanDashboard = async function() {
  if (!confirm("Yakin ingin mengosongkan saldo pendapatan kasir?")) return;
  try {
    const refSaldo = doc(dbMenu, "pengaturan", "saldo_kasir");
    await setDoc(refSaldo, { jumlah: 0 });
    saldoKasir = 0;
    document.getElementById("saldo-kasir").innerText = "Rp. 0";
    document.getElementById("total-pemasukan").innerText = "Rp. 0";
    document.getElementById("dash-total-pendapatan").innerText = "Rp. 0";
    alert("Saldo kasir berhasil dikosongkan.");
  } catch (error) {
    console.error("Gagal mereset saldo:", error);
    alert("Gagal mengosongkan pendapatan.");
  }
};

window.tutupDashboard = function() {
  document.getElementById("modal-dashboard").classList.add("hidden");
};

/* ==========================================
   11. ESCAPE HTML & REALTIME MENU
========================================== */
function escapeHTML(teks) {
  return String(teks ?? "").replace(/[&<>"']/g, karakter => {
    const daftar = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return daftar[karakter];
  });
}

function muatMenuRealtime() {
  const menuGrid = document.getElementById("menu-grid");
  onSnapshot(collection(dbMenu, "menu"), snapshot => {
    menuGrid.innerHTML = "";
    if (snapshot.empty) {
      menuGrid.innerHTML = `<p style="grid-column:span 2;text-align:center;">Belum ada menu tersedia. Silakan tambah menu.</p>`;
      return;
    }

    snapshot.forEach(docSnap => {
      const item = docSnap.data();
      const id = docSnap.id;
      const nama = escapeHTML(item.nama);
      const gambar = escapeHTML(item.gambar || "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400");
      const harga = Number(item.harga || 0);
      const modal = Number(item.modal || 0);
      const stok = Number(item.stok || 0);

      const card = document.createElement("div");
      card.className = "menu-card";
      card.innerHTML = `
        <img src="${gambar}" alt="${nama}">
        <h3>${nama}</h3>
        <p>Rp${harga.toLocaleString("id-ID")}</p>
        <p style="font-size:11px;color:#555;margin:0 8px 4px;">Stok: <b>${stok}</b></p>
        <div style="display:flex;gap:4px;margin:0 8px 6px;">
          <button class="btn-menu-tambah" style="flex:2;padding:6px;font-size:11px;cursor:pointer;background:linear-gradient(135deg,#16ad70,#078b60);color:white;border:none;border-radius:8px;font-weight:bold;" ${stok <= 0 ? "disabled" : ""}>+ Tambah</button>
          <button class="btn-menu-edit" style="flex:1;background:#f0ad4e;color:white;border:none;border-radius:8px;font-size:10px;">Edit</button>
          <button class="btn-menu-hapus" style="flex:1;background:#d9534f;color:white;border:none;border-radius:8px;font-size:10px;">Hapus</button>
        </div>
      `;

      card.querySelector(".btn-menu-tambah").addEventListener("click", () => { window.tambahKeKeranjang(id); });
      card.querySelector(".btn-menu-edit").addEventListener("click", () => { window.bukaFormEdit(id); });
      card.querySelector(".btn-menu-hapus").addEventListener("click", () => { window.hapusMenu(id); });

      menuGrid.appendChild(card);
    });
  }, error => {
    console.error("Gagal memuat menu realtime:", error);
  });
}

/* ==========================================
   12. KERANJANG & DISKON OTOMATIS 10%
========================================== */
window.tambahKeKeranjang = async function(id) {
  try {
    aktifkanSuara();
    const refMenu = doc(dbMenu, "menu", id);
    const snap = await getDoc(refMenu);
    if (!snap.exists()) {
      alert("Menu tidak ditemukan.");
      return;
    }

    const item = snap.data();
    const stok = Number(item.stok || 0);
    if (stok <= 0) {
      alert("Maaf, stok menu habis.");
      return;
    }

    const jumlahDiKeranjang = keranjangBelanja.filter(menu => menu.id === id).length;
    if (jumlahDiKeranjang >= stok) {
      alert("Jumlah pembelian sudah mencapai stok yang tersedia.");
      return;
    }

    keranjangBelanja.push({
      id,
      nama: item.nama,
      harga: Number(item.harga || 0),
      modal: Number(item.modal || 0)
    });

    hitungTotalHarga();
  } catch (error) {
    console.error("Gagal menambahkan menu:", error);
    alert("Gagal menambahkan menu ke keranjang.");
  }
};

function hitungTotalHarga() {
  const subtotal = keranjangBelanja.reduce((total, item) => total + Number(item.harga || 0), 0);
  const subtotalModal = keranjangBelanja.reduce((total, item) => total + Number(item.modal || 0), 0);

  const jumlahItem = keranjangBelanja.length;
  let diskon = 0;
  const infoPromo = document.getElementById("info-promo");

  if (jumlahItem >= 10) {
    diskon = subtotal * 0.10;
    if (infoPromo) infoPromo.innerText = `🎉 Promo Aktif: Beli ${jumlahItem} item (Diskon 10%!)`;
  } else if (jumlahItem > 0) {
    if (infoPromo) infoPromo.innerText = `🎉 Promo: Beli ${10 - jumlahItem} item lagi untuk diskon 10%!`;
  } else {
    if (infoPromo) infoPromo.innerText = `🎉 Promo: Beli min. 10 item diskon 10%!`;
  }

  totalHarga = subtotal - diskon;
  totalModalTrx = subtotalModal;

  document.getElementById("total-harga").innerText = `Rp. ${totalHarga.toLocaleString("id-ID")}`;
  document.getElementById("btn-bayar").disabled = keranjangBelanja.length === 0;
}

window.resetKeranjang = function() {
  if (transaksiSedangDibuat) {
    alert("Sedang membuat QR. Tunggu sebentar.");
    return;
  }
  keranjangBelanja = [];
  totalHarga = 0;
  totalModalTrx = 0;

  const infoPromo = document.getElementById("info-promo");
  if (infoPromo) infoPromo.innerText = `🎉 Promo: Beli min. 10 item diskon 10%!`;

  document.getElementById("total-harga").innerText = "Rp. 0";
  document.getElementById("btn-bayar").disabled = true;
};

/* ==========================================
  /* ==========================================
   13. FORM TAMBAH & EDIT MENU
========================================== */
window.bukaFormTambah = function() {
  document.getElementById("modal-title").innerText = "Tambah Menu Baru";
  document.getElementById("edit-menu-id").value = "";
  document.getElementById("input-nama").value = "";
  document.getElementById("input-harga").value = "";
  document.getElementById("input-modal").value = "";
  document.getElementById("input-stok").value = "";
  document.getElementById("input-file-gambar").value = "";
  gambarBase64Sementara = "";
  document.getElementById("modal-menu").classList.remove("hidden");
};

window.bukaFormEdit = async function(id) {
  try {
    const snap = await getDoc(doc(dbMenu, "menu", id));

    if (!snap.exists()) {
      alert("Menu tidak ditemukan.");
      return;
    }

    const item = snap.data();

    document.getElementById("modal-title").innerText = "Edit Menu";
    document.getElementById("edit-menu-id").value = id;
    document.getElementById("input-nama").value = item.nama || "";
    document.getElementById("input-harga").value = item.harga || "";
    document.getElementById("input-modal").value = item.modal || "";
    document.getElementById("input-stok").value = item.stok || "";
    document.getElementById("input-file-gambar").value = "";

    gambarBase64Sementara = item.gambar || "";

    document.getElementById("modal-menu").classList.remove("hidden");

  } catch (error) {
    console.error("Gagal membuka menu:", error);
    alert("Gagal membuka data menu.");
  }
};

window.tutupFormModal = function() {
  document.getElementById("modal-menu").classList.add("hidden");
};

window.simpanMenu = async function() {
  const id = document.getElementById("edit-menu-id").value;
  const nama = document.getElementById("input-nama").value.trim();
  const harga = Number(document.getElementById("input-harga").value);
  const modal = Number(document.getElementById("input-modal").value) || 0;
  const stokInput = document.getElementById("input-stok").value;
  const stok = Number(stokInput);

  const gambar = gambarBase64Sementara ||
    "https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400";

  if (
    !nama ||
    !Number.isFinite(harga) ||
    harga <= 0 ||
    stokInput === "" ||
    !Number.isFinite(stok) ||
    stok < 0
  ) {
    alert("Mohon isi nama, harga jual, dan stok dengan benar!");
    return;
  }

  try {
    let idMenu = id;

    if (id) {
      await updateDoc(doc(dbMenu, "menu", id), {
        nama,
        harga,
        modal,
        stok,
        gambar
      });
    } else {
      idMenu = "MENU-" + Date.now();

      await setDoc(doc(dbMenu, "menu", idMenu), {
        nama,
        harga,
        modal,
        stok,
        gambar
      });
    }

    const cekData = await getDoc(doc(dbMenu, "menu", idMenu));

    if (!cekData.exists()) {
      throw new Error("Data menu belum ditemukan di Firebase.");
    }

    tutupFormModal();
    alert("Menu berhasil disimpan ke Firebase!");

  } catch (error) {
    console.error("Gagal menyimpan menu:", error);
    alert("Gagal menyimpan menu: " + error.message);
  }
};

window.hapusMenu = async function(id) {
  if (!confirm("Apakah Anda yakin ingin menghapus menu ini?")) return;

  try {
    await deleteDoc(doc(dbMenu, "menu", id));
    alert("Menu berhasil dihapus.");

  } catch (error) {
    console.error("Gagal menghapus menu:", error);
    alert("Gagal menghapus menu: " + error.message);
  }
};

/* ==========================================
   14. QR CODE & PEMBAYARAN KASIR (POPUP)
========================================== */
window.buatTransaksiQR = async function() {
  if (transaksiSedangDibuat) return;

  if (totalHarga <= 0 || keranjangBelanja.length === 0) {
    alert("Keranjang masih kosong.");
    return;
  }

  aktifkanSuara();
  transaksiSedangDibuat = true;

  const tombolBayar = document.getElementById("btn-bayar");
  tombolBayar.disabled = true;

  const daftarItem = keranjangBelanja.map(item => ({
    id: item.id,
    nama: item.nama,
    harga: Number(item.harga),
    modal: Number(item.modal || 0)
  }));

  const totalBaru = totalHarga;
  const modalBaru = totalModalTrx;

  const idBaru = "TRX-" + Date.now() + "-" + Math.floor(Math.random() * 1000);
  trxIdSekarang = idBaru;

  if (unsubscribeListener) {
    unsubscribeListener();
    unsubscribeListener = null;
  }

  document.getElementById("tx-id-display").innerText = idBaru;
  document.getElementById("modal-qr").classList.remove("hidden");
  document.getElementById("status-box").className = "status-box status-pending";
  document.getElementById("status-teks").innerText = "Menunggu pembayaran...";

  try {
    await QRCode.toCanvas(
      document.getElementById("qr-canvas"),
      idBaru,
      { width: 140, margin: 1 }
    );

    await setDoc(doc(dbKasir, "transaksi", idBaru), {
      total: totalBaru,
      modal: modalBaru,
      items: daftarItem,
      status: "takterbayar",
      waktuBuat: Date.now()
    });

    listenStatusPembayaran(idBaru);

  } catch (error) {
    console.error("Gagal membuat transaksi QR:", error);
    alert("Gagal membuat transaksi QR: " + error.message);
    tombolBayar.disabled = keranjangBelanja.length === 0;

  } finally {
    transaksiSedangDibuat = false;
  }
};

window.tutupModalQR = function() {
  document.getElementById("modal-qr").classList.add("hidden");
  if (unsubscribeListener) {
    unsubscribeListener();
    unsubscribeListener = null;
  }
  const tombolBayar = document.getElementById("btn-bayar");
  tombolBayar.disabled = keranjangBelanja.length === 0;
};

function listenStatusPembayaran(trxId) {
  const refTrx = doc(dbKasir, "transaksi", trxId);

  unsubscribeListener = onSnapshot(
    refTrx,
    async docSnapshot => {
      if (!docSnapshot.exists()) return;

      const dataTransaksi = docSnapshot.data();

      if (dataTransaksi.status === "terbayar" && !transaksiDiproses.has(trxId)) {
        if (unsubscribeListener) {
          unsubscribeListener();
          unsubscribeListener = null;
        }

        document.getElementById("modal-qr").classList.add("hidden");

        await notifikasiPembayaran(
          dataTransaksi.total,
          dataTransaksi.modal || 0,
          trxId,
          dataTransaksi.items || []
        );
      }
    },
    error => {
      console.error("Gagal memantau pembayaran:", error);
    }
  );
}

/* ==========================================
   15. STRUK & BAGIKAN KE WHATSAPP
========================================== */
function tampilkanStruk(idTrx, totalFinal, daftarItem) {
  const waktuSekarang = new Date().toLocaleString("id-ID");

  document.getElementById("struk-id").innerText = idTrx;
  document.getElementById("struk-waktu").innerText = waktuSekarang;

  const tabelItem = document.getElementById("tabel-struk-item");
  tabelItem.innerHTML = "";

  let subtotal = 0;

  daftarItem.forEach(item => {
    subtotal += Number(item.harga || 0);

    const tr = document.createElement("tr");

    tr.innerHTML = `
      <td>${escapeHTML(item.nama)}</td>
      <td style="text-align:right;">
        Rp ${Number(item.harga).toLocaleString("id-ID")}
      </td>
    `;

    tabelItem.appendChild(tr);
  });

  document.getElementById("struk-subtotal").innerText = `Rp ${subtotal.toLocaleString("id-ID")}`;

  const diskonRow = document.getElementById("struk-diskon-row");
  let nominalDiskon = 0;

  if (daftarItem.length >= 10) {
    nominalDiskon = subtotal * 0.10;
    diskonRow.classList.remove("hidden");

    document.getElementById("struk-diskon").innerText = `-Rp ${nominalDiskon.toLocaleString("id-ID")}`;
  } else {
    diskonRow.classList.add("hidden");
  }

  document.getElementById("struk-total").innerText = `Rp ${Number(totalFinal).toLocaleString("id-ID")}`;

  dataStrukTerakhir = {
    idTrx,
    waktu: waktuSekarang,
    items: daftarItem,
    subtotal,
    diskon: nominalDiskon,
    total: Number(totalFinal)
  };

  document.getElementById("modal-struk").classList.remove("hidden");
}

window.bagikanStrukWA = function() {
  if (!dataStrukTerakhir) return;

  let pesan = `*=== STRUK KASIR PINTAR ===*\n`;

  pesan += `ID Trx : ${dataStrukTerakhir.idTrx}\n`;
  pesan += `Waktu  : ${dataStrukTerakhir.waktu}\n`;
  pesan += `--------------------------\n`;

  dataStrukTerakhir.items.forEach(item => {
    pesan += `• ${item.nama} : Rp ${Number(item.harga).toLocaleString("id-ID")}\n`;
  });

  pesan += `--------------------------\n`;
  pesan += `Subtotal : Rp ${dataStrukTerakhir.subtotal.toLocaleString("id-ID")}\n`;

  if (dataStrukTerakhir.diskon > 0) {
    pesan += `Diskon (10%) : -Rp ${dataStrukTerakhir.diskon.toLocaleString("id-ID")}\n`;
  }

  pesan += `*TOTAL LUNAS : Rp ${dataStrukTerakhir.total.toLocaleString("id-ID")}*\n`;
  pesan += `--------------------------\n`;
  pesan += `_Terima kasih telah berbelanja!_`;

  const urlWA = `https://api.whatsapp.com/send?text=${encodeURIComponent(pesan)}`;
  window.open(urlWA, "_blank");
};

window.tutupStruk = function() {
  document.getElementById("modal-struk").classList.add("hidden");
};

/* ==========================================
   16. INISIALISASI DOM
========================================== */
document.addEventListener("DOMContentLoaded", () => {
  muatSaldoKasir();
  muatMenuRealtime();
  hitungTotalHarga();

  const inputFile = document.getElementById("input-file-gambar");

  if (inputFile) {
    inputFile.addEventListener("change", function(event) {
      const file = event.target.files[0];

      if (!file) return;

      if (!file.type.startsWith("image/")) {
        alert("File harus berupa gambar.");
        inputFile.value = "";
        return;
      }

      const reader = new FileReader();

      reader.onload = function(e) {
        gambarBase64Sementara = e.target.result;
      };

      reader.onerror = function() {
        alert("Gagal membaca gambar.");
      };

      reader.readAsDataURL(file);
    });
  }
});