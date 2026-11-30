// ==========================================
// 1. IMPORT FIREBASE DAN FIRESTORE
// ==========================================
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
  getDoc
} from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import QRCode from "https://esm.sh/qrcode@1.5.3";

// ==========================================
// 2. KONFIGURASI FIREBASE 1 (CRUD MENU)
// ==========================================
const firebaseConfigMenu = {
  apiKey: "AIzaSyA9Y7W9t_3MFRj4oRybnr8MuUU8IiVC1b0",
  authDomain: "rpl2528-720aa.firebaseapp.com",
  projectId: "rpl2528-720aa",
  storageBucket: "rpl2528-720aa.firebasestorage.app",
  messagingSenderId: "715967831691",
  appId: "1:715967831691:web:475f2e70041657c2bd3e8e"
};

// ==========================================
// 3. KONFIGURASI FIREBASE 2 (KASIR & QR)
// ==========================================
const firebaseConfigKasir = {
  apiKey: "AIzaSyA6I1Tvw61wzc6-2MVmcWXfZ17IwDYj7u4",
  authDomain: "rpl25-b6db4.firebaseapp.com",
  projectId: "rpl25-b6db4",
  storageBucket: "rpl25-b6db4.firebasestorage.app",
  messagingSenderId: "643920833293",
  appId: "1:643920833293:web:f5ac7fdc746e4e410d5e44"
};

// ==========================================
// 4. INISIALISASI KEDUA FIREBASE
// ==========================================
const appMenu = initializeApp(firebaseConfigMenu, "appMenu");
const dbMenu = getFirestore(appMenu);

const appKasir = initializeApp(firebaseConfigKasir, "appKasir");
const dbKasir = getFirestore(appKasir);

// ==========================================
// 5. KONDISI APLIKASI
// ==========================================
let totalHarga = 0;
let totalModal = 0;
let saldoKasir = 0;
let trxIdSekarang = "";
let unsubscribeListener = null;
let suaraDiaktifkan = false;
let gambarBase64Sementara = "";
let keranjangBelanja = [];
let cacheTransaksi = [];

// ==========================================
// 6. FITUR SUARA KASIR
// ==========================================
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
  ucapan.rate = 0.80;
  ucapan.pitch = 1;
  ucapan.volume = 1;
  window.speechSynthesis.speak(ucapan);
}

function ubahIdMenjadiSuara(id) {
  return id.replace("TRX-", "T R X ").split("").join(" ").trim();
}

// ==========================================
// 7. MEMUAT & MENYIMPAN SALDO PERMANEN
// ==========================================
async function muatSaldoKasir() {
  try {
    const refSaldo = doc(dbKasir, "pengaturan", "saldo_kasir");
    const docSnap = await getDoc(refSaldo);
    if (docSnap.exists()) {
      saldoKasir = docSnap.data().jumlah || 0;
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

// ==========================================
// 8. KURANGI STOK MENU DI FIRESTORE
// ==========================================
async function kurangiStokMenu() {
  try {
    for (let item of keranjangBelanja) {
      const querySnapshot = await getDocs(collection(dbMenu, "menu"));
      querySnapshot.forEach(async (docSnap) => {
        const dataMenu = docSnap.data();
        if (dataMenu.nama.toLowerCase() === item.nama.toLowerCase()) {
          const stokBaru = Math.max(0, Number(dataMenu.stok || 0) - 1);
          await updateDoc(doc(dbMenu, "menu", docSnap.id), { stok: stokBaru });
        }
      });
    }
  } catch (error) {
    console.error("Gagal mengurangi stok:", error);
  }
}

// ==========================================
// 9. NOTIFIKASI PEMBAYARAN & STRUK OTOMATIS
// ==========================================
async function notifikasiPembayaran(total, idTransaksi) {
  const lama = document.getElementById("notifikasi-kasir");
  if (lama) lama.remove();

  const notifikasi = document.createElement("div");
  notifikasi.id = "notifikasi-kasir";
  notifikasi.innerHTML = `
    <div style="font-size:45px;">✅</div>
    <h3 style="margin:5px 0; color:#155724;">PEMBAYARAN BERHASIL!</h3>
    <p style="margin:2px 0; font-size:13px;">Saldo Masuk:</p>
    <h2 style="margin:5px 0; color:#0b6623;">Rp. ${Number(total).toLocaleString("id-ID")}</h2>
    <p style="margin:2px 0; font-size:12px;">ID: <b>${idTransaksi}</b></p>
    <p style="margin-top:5px; font-size:12px;">Status: <b>LUNAS (Struk Dicetak)</b></p>
  `;
  notifikasi.style.cssText = `
    position: fixed; top: 20px; left: 5%; width: 90%; box-sizing: border-box;
    background: #d4edda; color: #155724; padding: 20px; border-radius: 20px;
    text-align: center; z-index: 99999; box-shadow: 0 8px 25px rgba(0,0,0,0.25);
    font-family: Arial, sans-serif; border: 2px solid #c3e6cb;
  `;
  document.body.appendChild(notifikasi);

  await kurangiStokMenu();

  saldoKasir += Number(total);
  try {
    const refSaldo = doc(dbKasir, "pengaturan", "saldo_kasir");
    await setDoc(refSaldo, { jumlah: saldoKasir });
  } catch (error) {
    console.error("Gagal menyimpan saldo:", error);
  }

  document.getElementById("saldo-kasir").innerText = `Rp. ${saldoKasir.toLocaleString("id-ID")}`;
  document.getElementById("total-pemasukan").innerText = `Rp. ${saldoKasir.toLocaleString("id-ID")}`;

  const nominalSuara = Number(total).toLocaleString("id-ID");
  const idSuara = ubahIdMenjadiSuara(idTransaksi);
  suaraKasir(`Pembayaran berhasil. Uang masuk sebesar ${nominalSuara} rupiah. ID transaksi ${idSuara}. Terima kasih.`);

  // Tampilkan Struk Pembayaran Otomatis
  tampilkanStruk(idTransaksi, total);

  setTimeout(() => { notifikasi.remove(); }, 6000);
}

// ==========================================
// 10. FITUR STRUK BELANJA
// ==========================================
function tampilkanStruk(idTrx, totalFinal) {
  document.getElementById("struk-id").innerText = idTrx;
  document.getElementById("struk-waktu").innerText = new Date().toLocaleString("id-ID");
  
  const tabelItem = document.getElementById("tabel-struk-item");
  tabelItem.innerHTML = "";

  let subtotal = 0;
  keranjangBelanja.forEach(item => {
    subtotal += Number(item.harga);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${item.nama}</td>
      <td style="text-align: right;">Rp ${Number(item.harga).toLocaleString("id-ID")}</td>
    `;
    tabelItem.appendChild(tr);
  });

  document.getElementById("struk-subtotal").innerText = `Rp ${subtotal.toLocaleString("id-ID")}`;
  
  const diskonRow = document.getElementById("struk-diskon-row");
  if (keranjangBelanja.length >= 10) {
    const diskon = subtotal * 0.10;
    diskonRow.classList.remove("hidden");
    document.getElementById("struk-diskon").innerText = `-Rp ${diskon.toLocaleString("id-ID")}`;
  } else {
    diskonRow.classList.add("hidden");
  }

  document.getElementById("struk-total").innerText = `Rp ${Number(totalFinal).toLocaleString("id-ID")}`;
  document.getElementById("modal-struk").classList.remove("hidden");
}

window.cetakStrukFisik = function() {
  window.print();
}

window.tutupStruk = function() {
  document.getElementById("modal-struk").classList.add("hidden");
  resetKeranjang();
}

// ==========================================
// 11. DASHBOARD LAPORAN & KEUNTUNGAN
// ==========================================
window.bukaDashboard = async function() {
  document.getElementById("modal-dashboard").classList.remove("hidden");
  document.getElementById("filter-laporan").value = "semua";
  document.getElementById("wrapper-input-tanggal").classList.add("hidden");
  
  const tbody = document.getElementById("tabel-riwayat-body");
  tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding:15px; color:#71808a;">Memuat data...</td></tr>`;

  try {
    const querySnapshot = await getDocs(collection(dbKasir, "transaksi"));
    cacheTransaksi = [];

    querySnapshot.forEach((docSnap) => {
      cacheTransaksi.push({ id: docSnap.id, ...docSnap.data() });
    });

    renderTabelLaporan(cacheTransaksi);
  } catch (error) {
    console.error("Gagal mengambil data laporan:", error);
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:red; padding:15px;">Gagal memuat data dari database.</td></tr>`;
  }
}

window.gantiFilterLaporan = function() {
  const filterVal = document.getElementById("filter-laporan").value;
  const wrapperTanggal = document.getElementById("wrapper-input-tanggal");

  if (filterVal === "tanggal") {
    wrapperTanggal.classList.remove("hidden");
    if (!document.getElementById("input-filter-tanggal").value) {
      document.getElementById("input-filter-tanggal").value = new Date().toISOString().split("T")[0];
    }
  } else {
    wrapperTanggal.classList.add("hidden");
  }
  filterDataLaporan();
}

window.filterDataLaporan = function() {
  const filterVal = document.getElementById("filter-laporan").value;
  const tanggalInput = document.getElementById("input-filter-tanggal").value;
  const sekarang = new Date();

  const dataFiltered = cacheTransaksi.filter(item => {
    if (!item.waktuBuat) return false;
    const waktuTrx = new Date(item.waktuBuat);

    if (filterVal === "hari") {
      return waktuTrx.toDateString() === sekarang.toDateString();
    } else if (filterVal === "minggu") {
      const selisihHari = (sekarang - waktuTrx) / (1000 * 60 * 60 * 24);
      return selisihHari <= 7 && selisihHari >= 0;
    } else if (filterVal === "bulan") {
      return (
        waktuTrx.getMonth() === sekarang.getMonth() &&
        waktuTrx.getFullYear() === sekarang.getFullYear()
      );
    } else if (filterVal === "tanggal" && tanggalInput) {
      return waktuTrx.toISOString().split("T")[0] === tanggalInput;
    }
    return true; 
  });

  renderTabelLaporan(dataFiltered);
}

function renderTabelLaporan(dataList) {
  const tbody = document.getElementById("tabel-riwayat-body");
  tbody.innerHTML = "";

  let totalPendapatanLunas = 0;
  let totalKeuntunganLunas = 0;
  let jumlahTrxSukses = 0;

  if (dataList.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; padding:15px; color:#71808a;">Tidak ada transaksi ditemukan.</td></tr>`;
    document.getElementById("dash-total-pendapatan").innerText = `Rp. 0`;
    document.getElementById("dash-total-keuntungan").innerText = `Rp. 0`;
    document.getElementById("dash-total-transaksi").innerText = 0;
    return;
  }

  dataList.forEach((data) => {
    const idTrx = data.id;
    const total = Number(data.total || 0);
    const modal = Number(data.modal || 0);
    const status = data.status || "takterbayar";
    const waktu = data.waktuBuat ? new Date(data.waktuBuat).toLocaleString("id-ID") : "-";

    if (status === "terbayar") {
      totalPendapatanLunas += total;
      totalKeuntunganLunas += (total - modal);
      jumlahTrxSukses++;
    }

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td style="padding:8px; border-bottom:1px solid #e8edef;"><b>${idTrx}</b></td>
      <td style="padding:8px; border-bottom:1px solid #e8edef;">Rp ${total.toLocaleString("id-ID")}</td>
      <td style="padding:8px; border-bottom:1px solid #e8edef;">
        <span style="padding:2px 6px; border-radius:5px; font-size:9px; font-weight:bold; background:${status === 'terbayar' ? '#e1f8eb; color:#087747;' : '#fff5dc; color:#946400;'}">
          ${status === 'terbayar' ? 'LUNAS' : 'PENDING'}
        </span>
      </td>
      <td style="padding:8px; border-bottom:1px solid #e8edef; color:#666; font-size:10px;">${waktu}</td>
    `;
    tbody.appendChild(tr);
  });

  document.getElementById("dash-total-pendapatan").innerText = `Rp. ${totalPendapatanLunas.toLocaleString("id-ID")}`;
  document.getElementById("dash-total-keuntungan").innerText = `Rp. ${totalKeuntunganLunas.toLocaleString("id-ID")}`;
  document.getElementById("dash-total-transaksi").innerText = jumlahTrxSukses;
}

window.kosongkanPendapatanDashboard = async function() {
  if (confirm("Apakah Anda yakin ingin mengosongkan/mereset saldo pendapatan kasir menjadi Rp. 0?")) {
    try {
      saldoKasir = 0;
      const refSaldo = doc(dbKasir, "pengaturan", "saldo_kasir");
      await setDoc(refSaldo, { jumlah: 0 });

      document.getElementById("saldo-kasir").innerText = `Rp. 0`;
      document.getElementById("total-pemasukan").innerText = `Rp. 0`;
      document.getElementById("dash-total-pendapatan").innerText = `Rp. 0`;
      document.getElementById("dash-total-keuntungan").innerText = `Rp. 0`;
      alert("Pendapatan kasir berhasil dikosongkan.");
    } catch (error) {
      console.error("Gagal mengosongkan saldo:", error);
      alert("Terjadi kesalahan saat mengosongkan pendapatan.");
    }
  }
}

window.tutupDashboard = function() {
  document.getElementById("modal-dashboard").classList.add("hidden");
}

// ==========================================
// 12. REALTIME MENU & CRUD
// ==========================================
function muatMenuRealtime() {
  const menuGrid = document.getElementById("menu-grid");
  
  onSnapshot(collection(dbMenu, "menu"), (snapshot) => {
    menuGrid.innerHTML = "";
    
    if (snapshot.empty) {
      menuGrid.innerHTML = `<p style="grid-column: span 2; text-align:center; color:#71808a;">Belum ada menu tersedia. Silakan tambah menu.</p>`;
      return;
    }

    snapshot.forEach((docSnap) => {
      const item = docSnap.data();
      const id = docSnap.id;

      const card = document.createElement("div");
      card.className = "menu-card";
      card.innerHTML = `
        <img src="${item.gambar || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400'}" alt="${item.nama}">
        <h3>${item.nama}</h3>
        <p>Rp${Number(item.harga).toLocaleString("id-ID")}</p>
        <p style="font-size:11px; color:#555; margin: 0 8px 4px;">Stok: <b>${item.stok}</b></p>
        <div style="display:flex; gap:4px; margin: 0 8px 6px;">
          <button style="flex:2; padding:6px; font-size:11px; cursor:pointer; background:linear-gradient(135deg, #16ad70, #078b60); color:white; border:none; border-radius:8px; font-weight:bold;" onclick="tambahKeKeranjang('${item.nama}', ${item.harga}, ${item.modal || 0})">+ Tambah</button>
          <button style="flex:1; background:#f0ad4e; color:white; border:none; border-radius:8px; font-size:10px; cursor:pointer;" onclick="bukaFormEdit('${id}', '${item.nama}', ${item.harga}, ${item.modal || 0}, ${item.stok}, '${item.gambar || ''}')">Edit</button>
          <button style="flex:1; background:#d9534f; color:white; border:none; border-radius:8px; font-size:10px; cursor:pointer;" onclick="hapusMenu('${id}')">Hapus</button>
        </div>
      `;
      menuGrid.appendChild(card);
    });
  });
}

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
}

window.bukaFormEdit = function(id, nama, harga, modal, stok, gambarLama) {
  document.getElementById("modal-title").innerText = "Edit Menu";
  document.getElementById("edit-menu-id").value = id;
  document.getElementById("input-nama").value = nama;
  document.getElementById("input-harga").value = harga;
  document.getElementById("input-modal").value = modal;
  document.getElementById("input-stok").value = stok;
  document.getElementById("input-file-gambar").value = "";
  gambarBase64Sementara = gambarLama || "";
  document.getElementById("modal-menu").classList.remove("hidden");
}

window.tutupFormModal = function() {
  document.getElementById("modal-menu").classList.add("hidden");
}

document.addEventListener("DOMContentLoaded", () => {
  muatSaldoKasir();
  muatMenuRealtime();

  const inputFile = document.getElementById("input-file-gambar");
  if (inputFile) {
    inputFile.addEventListener("change", function(event) {
      const file = event.target.files[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = function(e) {
          gambarBase64Sementara = e.target.result;
        };
        reader.readAsDataURL(file);
      }
    });
  }
});

window.simpanMenu = async function() {
  const id = document.getElementById("edit-menu-id").value;
  const nama = document.getElementById("input-nama").value;
  const harga = Number(document.getElementById("input-harga").value);
  const modal = Number(document.getElementById("input-modal").value) || 0;
  const stok = Number(document.getElementById("input-stok").value);
  const gambar = gambarBase64Sementara || 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400';

  if (!nama || !harga || stok < 0) {
    alert("Mohon isi nama, harga jual, dan stok dengan benar!");
    return;
  }

  try {
    if (id) {
      await updateDoc(doc(dbMenu, "menu", id), { nama, harga, modal, stok, gambar });
    } else {
      const newId = "MENU-" + Date.now();
      await setDoc(doc(dbMenu, "menu", newId), { nama, harga, modal, stok, gambar });
    }
    tutupFormModal();
  } catch (error) {
    console.error("Gagal menyimpan menu:", error);
    alert("Terjadi kesalahan saat menyimpan menu.");
  }
}

window.hapusMenu = async function(id) {
  if (confirm("Apakah Anda yakin ingin menghapus menu ini?")) {
    try {
      await deleteDoc(doc(dbMenu, "menu", id));
    } catch (error) {
      console.error("Gagal menghapus menu:", error);
    }
  }
}

// ==========================================
// ==========================================
// 13. KERANJANG, PROMO MIN 10, & QR
// ==========================================
window.tambahKeKeranjang = function(nama, harga, modal) {
  aktifkanSuara();
  keranjangBelanja.push({ nama, harga, modal });
  hitungTotalBelanja();
};

function hitungTotalBelanja() {
  let subtotal = 0;
  let modalTotal = 0;

  keranjangBelanja.forEach(item => {
    subtotal += Number(item.harga);
    modalTotal += Number(item.modal);
  });

  const jumlahItem = keranjangBelanja.length;
  let diskon = 0;

  if (jumlahItem >= 10) {
    diskon = subtotal * 0.10; 
    document.getElementById("info-promo").innerText = `🎉 Promo Aktif: Beli ${jumlahItem} item (Diskon 10%!)`;
  } else if (jumlahItem > 0) {
    document.getElementById("info-promo").innerText = `🎉 Promo: Beli ${10 - jumlahItem} item lagi untuk dapat diskon 10%!`;
  } else {
    document.getElementById("info-promo").innerText = `🎉 Promo: Beli min. 10 item diskon 10%!`;
  }

  totalHarga = subtotal - diskon;
  totalModal = modalTotal;

  document.getElementById("total-harga").innerText = `Rp. ${totalHarga.toLocaleString("id-ID")}`;
  document.getElementById("btn-bayar").disabled = keranjangBelanja.length === 0;
}

window.resetKeranjang = function() {
  totalHarga = 0;
  totalModal = 0;
  keranjangBelanja = [];
  document.getElementById("total-harga").innerText = "Rp. 0";
  document.getElementById("info-promo").innerText = `🎉 Promo: Beli min. 10 item diskon 10%!`;
  document.getElementById("btn-bayar").disabled = true;
  document.getElementById("qr-section").classList.add("hidden");
  if (unsubscribeListener) {
    unsubscribeListener();
    unsubscribeListener = null;
  }
  trxIdSekarang = "";
};

window.buatTransaksiQR = async function() {
  aktifkanSuara();
  if (totalHarga === 0) return;

  if (unsubscribeListener) {
    unsubscribeListener();
    unsubscribeListener = null;
  }

  trxIdSekarang = "TRX-" + Math.floor(1000 + Math.random() * 9000);
  document.getElementById("tx-id-display").innerText = trxIdSekarang;
  document.getElementById("qr-section").classList.remove("hidden");
  document.getElementById("status-box").className = "status-box status-pending";
  document.getElementById("status-teks").innerText = "Menunggu pembayaran...";
  document.getElementById("qr-canvas").style.opacity = 1;

  const elemenCanvas = document.getElementById("qr-canvas");
  try {
    await QRCode.toCanvas(elemenCanvas, trxIdSekarang, { width: 140, margin: 1 });
  } catch (error) {
    console.log("Gagal membuat QR Code:", error);
    return;
  }

  const refTrx = doc(dbKasir, "transaksi", trxIdSekarang);
  try {
    await setDoc(refTrx, {
      total: totalHarga,
      modal: totalModal,
      status: "takterbayar",
      waktuBuat: Date.now()
    });
  } catch (error) {
    console.log("Gagal menyimpan transaksi:", error);
    return;
  }

  listenStatusPembayaran(trxIdSekarang);
};

function listenStatusPembayaran(trxId) {
  const refTrx = doc(dbKasir, "transaksi", trxId);
  unsubscribeListener = onSnapshot(refTrx, (docSnapshot) => {
    if (!docSnapshot.exists()) return;
    const dataTransaksi = docSnapshot.data();

    if (dataTransaksi.status === "terbayar") {
      document.getElementById("status-box").className = "status-box status-success";
      document.getElementById("status-teks").innerText = "🥳 LUNAS";
      document.getElementById("qr-canvas").style.opacity = "0.2";

      notifikasiPembayaran(dataTransaksi.total, trxId);

      if (unsubscribeListener) {
        unsubscribeListener();
        unsubscribeListener = null;
      }
    }
  }, (error) => {
    console.log("Gagal memantau pembayaran:", error);
  });
}