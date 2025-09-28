(function(){
	var entSel=document.getElementById('id_entite');
	var clsSel=document.getElementById('id_classe');
	
	function loadClasses(){
		var eid=entSel.value;
		console.log('Chargement des classes pour entité:', eid);
		clsSel.innerHTML='<option value="">-- toutes --</option>';
		if(!eid){ 
			console.log('Aucune entité sélectionnée');
			return; 
		}
		
		var base = (typeof window !== 'undefined' && window.__RECHERCHE_CLASSES_PATH__) ? window.__RECHERCHE_CLASSES_PATH__ : '/archiviste/recherche/classes';
		var url = base + '?id_entite=' + encodeURIComponent(eid);
		console.log('Requête AJAX vers:', url);
		fetch(url)
			.then(function(r){ 
				console.log('Réponse reçue:', r.status);
				if(!r.ok) throw new Error('Erreur de chargement: ' + r.status);
				return r.json(); 
			})
			.then(function(rows){
				console.log('Classes reçues:', rows);
				rows.forEach(function(c){
					var opt=document.createElement('option');
					opt.value=c.id_classe;
					opt.textContent=c.code_classe+' - '+c.intitule;
					clsSel.appendChild(opt);
				});
				console.log('Classes ajoutées au menu');
			})
			.catch(function(err){
				console.error('Erreur lors du chargement des classes:', err);
				clsSel.innerHTML='<option value="">-- Erreur de chargement --</option>';
			});
	}
	
	console.log('Ajout de l\'événement change sur:', entSel);
	entSel.addEventListener('change', function(){
		console.log('Changement d\'entité détecté');
		loadClasses();
	});
	
	// Test initial
	console.log('Valeur initiale de l\'entité:', entSel.value);
	if(entSel.value) {
		console.log('Chargement initial des classes');
		loadClasses();
	}
	
	// Fonctions pour les réservations
	function toggleAllCheckboxes(selectAllCheckbox) {
		var checkboxes = document.querySelectorAll('.dossier-checkbox');
		checkboxes.forEach(function(checkbox) {
			if (!checkbox.disabled && checkbox.offsetParent !== null) {
				checkbox.checked = selectAllCheckbox.checked;
			}
		});
		updateReserveButton();
	}
	
	function updateReserveButton() {
		var checkboxes = Array.prototype.slice.call(document.querySelectorAll('.dossier-checkbox:checked'))
			.filter(function(cb){ return !cb.disabled && cb.offsetParent !== null; });
		var reserveBtn = document.getElementById('reserveBtn');
		var selectionCount = document.getElementById('selectionCount');
		
		if (checkboxes.length > 0) {
			reserveBtn.disabled = false;
			selectionCount.textContent = checkboxes.length + ' dossier' + (checkboxes.length > 1 ? 's' : '') + ' sélectionné' + (checkboxes.length > 1 ? 's' : '');
		} else {
			reserveBtn.disabled = true;
			selectionCount.textContent = 'Aucun dossier sélectionné';
		}
	}
	
	function attachReservationHandlers() {
		var checkboxes = document.querySelectorAll('.dossier-checkbox');
		console.log('Cases à cocher trouvées:', checkboxes.length);
		checkboxes.forEach(function(checkbox) {
			checkbox.addEventListener('change', updateReserveButton, { once: false });
		});
		// Délégation d'événements pour capturer toute case ajoutée dynamiquement
		document.addEventListener('change', function(e){
			if (e && e.target && e.target.classList && e.target.classList.contains('dossier-checkbox')) {
				updateReserveButton();
			}
		});
		// Mise à jour initiale
		updateReserveButton();

		var form = document.getElementById('reservationForm');
		if (form && !form._reserveDebugBound) {
			form.addEventListener('submit', function(e) {
				var checkedBoxes = document.querySelectorAll('.dossier-checkbox:checked');
				console.log('Soumission du formulaire - Cases cochées:', checkedBoxes.length);
				if (checkedBoxes.length === 0) {
					// Empêcher l'envoi vide côté client
					e.preventDefault();
					updateReserveButton();
					return false;
				}
			});
			form._reserveDebugBound = true;
		}
	}

	// Attacher immédiatement et aussi après le DOMContentLoaded (sécurité)
	attachReservationHandlers();
	document.addEventListener('DOMContentLoaded', attachReservationHandlers);
	
	// Exposer les fonctions globalement
	window.toggleAllCheckboxes = toggleAllCheckboxes;
})();
