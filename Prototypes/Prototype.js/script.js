
  $(document).ready(function () {
    // Contact form alert
    $('#contact-form').on('submit', function (e) {
      e.preventDefault();
      alert('✅ Message sent successfully!');
      $(this).trigger("reset"); // reset form fields
    });

    // Project card hover effect
    $('.project-card').hover(
      function () {
        $(this).css('box-shadow', '0 0 20px rgba(0, 0, 0, 0.2)');
        $(this).css('transform', 'scale(1.03)');
      },
      function () {
        $(this).css('box-shadow', '0 0 10px rgba(0, 0, 0, 0.1)');
        $(this).css('transform', 'scale(1)');
      }
    );

    // Smooth scroll to sections
    $('a[href^="#"]').on('click', function (e) {
      e.preventDefault();
      const target = $(this.getAttribute('href'));
      if (target.length) {
        $('html, body').animate({
          scrollTop: target.offset().top - 70
        }, 800);
      }
    });

    // Animate on scroll
    function animateOnScroll() {
      $('.animate-on-scroll').each(function () {
        const elementTop = $(this).offset().top;
        const scrollTop = $(window).scrollTop();
        const windowHeight = $(window).height();
        if (elementTop < scrollTop + windowHeight - 100) {
          $(this).addClass('fade-in');
        }
      });
    }

    // Trigger scroll animation
    animateOnScroll();
    $(window).on('scroll', animateOnScroll);

    // Back to top button (optional)
    $('#backToTop').hide();
    $(window).scroll(function () {
     if ($(this).scrollTop() > 50) {
  $('#backToTop').fadeIn();
} else {
  $('#backToTop').fadeOut();
}

    });
    $('#backToTop').click(function () {
      $('html, body').animate({ scrollTop: 0 }, 600);
      return false;
    });
  });

