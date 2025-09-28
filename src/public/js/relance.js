(function(){
	function toggleAllCheckboxes(selectAllCheckbox) {
		var checkboxes = document.querySelectorAll('.prelevement-checkbox');
		checkboxes.forEach(function(checkbox) {
			checkbox.checked = selectAllCheckbox.checked;
		});
		updateRelanceButton();
	}
	
	function updateRelanceButton() {
		var checkboxes = document.querySelectorAll('.prelevement-checkbox:checked');
		var relanceBtn = document.getElementById('relanceBtn');
		var selectionCount = document.getElementById('selectionCount');
		
		if (checkboxes.length > 0) {
			relanceBtn.disabled = false;
			selectionCount.textContent = checkboxes.length + ' prélèvement' + (checkboxes.length > 1 ? 's' : '') + ' sélectionné' + (checkboxes.length > 1 ? 's' : '');
		} else {
			relanceBtn.disabled = true;
			selectionCount.textContent = 'Aucun prélèvement sélectionné';
		}
	}
	
	// Ajouter les événements aux cases à cocher
	document.addEventListener('DOMContentLoaded', function() {
		var checkboxes = document.querySelectorAll('.prelevement-checkbox');
		console.log('Cases à cocher trouvées:', checkboxes.length);
		checkboxes.forEach(function(checkbox) {
			checkbox.addEventListener('change', updateRelanceButton);
		});
		
		// Ajouter un événement de soumission pour déboguer
		var form = document.getElementById('relanceForm');
		if (form) {
			form.addEventListener('submit', function(e) {
				var checkedBoxes = document.querySelectorAll('.prelevement-checkbox:checked');
				console.log('Soumission du formulaire - Prélèvements sélectionnés:', checkedBoxes.length);
				checkedBoxes.forEach(function(box, index) {
					console.log('Prélèvement', index, ':', box.name, '=', box.value);
				});
			});
		}
	});
	
	// Exposer les fonctions globalement
	window.toggleAllCheckboxes = toggleAllCheckboxes;
})();
